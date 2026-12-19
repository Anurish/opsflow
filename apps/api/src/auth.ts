import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, TokenKind } from '@prisma/client';
import type { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { config } from './config';
import { digest, hashPassword, matchesPassword, secret } from './crypto';
import { EmailInput, LoginInput, NameInput, RegisterInput, ResetInput } from './dto';
import { Database, Infrastructure } from './infrastructure';

export const sessionCookie = config.COOKIE_SECURE ? '__Host-opsflow' : 'opsflow';
const oauthCookie = config.COOKIE_SECURE ? '__Host-opsflow-oauth' : 'opsflow-oauth';
const cookieOptions = { httpOnly: true, secure: config.COOKIE_SECURE, sameSite: 'lax' as const, path: '/' };
const day = 86400000;
export const visibleUser = { id: true, name: true, email: true, verifiedAt: true } satisfies Prisma.UserSelect;

@Injectable()
export class AuthService {
  constructor(private readonly db: Database, private readonly infra: Infrastructure) {}
  private readonly google = new OAuth2Client(config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET, config.APP_ORIGIN + '/api/auth/google/callback');

  async identify(req: Request, verified = true) {
    return this.identifyCredential(req.cookies?.[sessionCookie], verified);
  }

  async identifyCredential(value: unknown, verified = true) {
    if (typeof value !== 'string' || !/^[\w-]{43}$/.test(value)) throw new UnauthorizedException('Sign in to continue.');
    const session = await this.db.session.findUnique({
      where: { digest: digest(value) }, include: { user: { select: visibleUser } }
    });
    if (!session || session.expiresAt <= new Date() || session.absoluteExpiresAt <= new Date()) {
      throw new UnauthorizedException('Your session has expired. Sign in again.');
    }
    if (verified && !session.user.verifiedAt) throw new ForbiddenException('Verify your email to continue.');
    return session;
  }

  private async issue(userId: string, authVersion: number, req: Request, res: Response) {
    const token = secret();
    const now = Date.now();
    const previous = req.cookies[sessionCookie] as unknown;
    const session = await this.db.transaction(async tx => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { authVersion: true } });
      if (user.authVersion !== authVersion) throw new UnauthorizedException('Sign in again with your current credentials.');
      if (typeof previous === 'string') {
        const hash = digest(previous);
        await tx.session.deleteMany({ where: { OR: [{ digest: hash }, { previousDigest: hash }] } });
      }
      const membership = await tx.membership.findFirst({ where: { userId }, orderBy: { joinedAt: 'asc' } });
      return tx.session.create({ data: {
        digest: digest(token), userId, activeOrganizationId: membership?.organizationId,
        expiresAt: new Date(now + 7 * day), absoluteExpiresAt: new Date(now + 30 * day)
      } });
    });
    this.setSession(res, token, session.expiresAt);
  }

  private setSession(res: Response, token: string, expires: Date) {
    res.cookie(sessionCookie, token, { ...cookieOptions, expires });
  }

  async rotate(req: Request, res: Response) {
    const session = await this.identify(req, false);
    const now = Date.now();
    if (now - session.rotatedAt.getTime() < day) return session;
    const token = secret();
    const expiresAt = new Date(Math.min(now + 7 * day, session.absoluteExpiresAt.getTime()));
    const result = await this.db.session.updateMany({
      where: { digest: session.digest, expiresAt: { gt: new Date() }, rotatedAt: session.rotatedAt },
      data: { digest: digest(token), previousDigest: session.digest, rotatedAt: new Date(now), expiresAt }
    });
    if (result.count) this.setSession(res, token, expiresAt);
    return session;
  }

  async login(input: LoginInput, req: Request, res: Response) {
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    if (!(await matchesPassword(input.password, user?.password ?? null)) || !user) {
      throw new UnauthorizedException('Check your email and password.');
    }
    await this.issue(user.id, user.authVersion, req, res);
    return { verified: Boolean(user.verifiedAt) };
  }

  async register(input: RegisterInput) {
    const password = await hashPassword(input.password);
    const user = await this.db.user.upsert({
      where: { email: input.email }, update: {}, create: { email: input.email, name: input.name, password }
    });
    if (!user.verifiedAt && user.password === password) await this.sendAccountLink(user, 'VERIFY');
    return { ok: true };
  }

  private async sendAccountLink(user: { id: string; email: string }, kind: TokenKind) {
    const token = secret();
    const entry = { digest: digest(token), expiresAt: new Date(Date.now() + (kind === 'VERIFY' ? day : 1800000)) };
    await this.db.accountToken.upsert({
      where: { userId_kind: { userId: user.id, kind } },
      create: { ...entry, userId: user.id, kind }, update: entry
    });
    await this.infra.sendLink(user.email, kind === 'VERIFY' ? 'Verify your OpsFlow email' : 'Reset your OpsFlow password',
      kind === 'VERIFY' ? '/verify' : '/reset', token);
  }

  async requestLink(email: string, kind: TokenKind) {
    const user = await this.db.user.findUnique({ where: { email } });
    if (user && (kind === 'VERIFY' ? !user.verifiedAt : Boolean(user.verifiedAt && user.password))) {
      await this.sendAccountLink(user, kind);
    }
    return { ok: true };
  }

  async consume(value: string, kind: TokenKind, password?: string) {
    const tokenDigest = digest(value);
    const hashed = kind === 'RESET' && password ? await hashPassword(password) : undefined;
    return this.db.transaction(async tx => {
      const token = await tx.accountToken.findUnique({ where: { digest: tokenDigest } });
      if (!token || token.kind !== kind || token.expiresAt <= new Date()) throw new BadRequestException('This link is invalid or expired.');
      if (kind === 'VERIFY') {
        const user = await tx.user.findUniqueOrThrow({ where: { id: token.userId }, select: { password: true } });
        if (!password || !await matchesPassword(password, user.password)) throw new BadRequestException('Check your registration password.');
      }
      await tx.accountToken.delete({ where: { digest: tokenDigest } });
      if (kind === 'VERIFY') {
        await tx.user.update({ where: { id: token.userId }, data: { verifiedAt: new Date() } });
      } else {
        await tx.user.update({ where: { id: token.userId }, data: { password: hashed, authVersion: { increment: 1 } } });
        await tx.session.deleteMany({ where: { userId: token.userId } });
      }
      return { ok: true };
    });
  }

  async logout(req: Request, res: Response) {
    const token = req.cookies[sessionCookie] as unknown;
    if (typeof token === 'string') {
      const hash = digest(token);
      await this.db.session.deleteMany({ where: { OR: [{ digest: hash }, { previousDigest: hash }] } });
    }
    res.clearCookie(sessionCookie, cookieOptions);
    return { ok: true };
  }

  async me(req: Request, res: Response) {
    const session = await this.rotate(req, res);
    const organizations = session.user.verifiedAt ? await this.db.membership.findMany({
      where: { userId: session.userId }, orderBy: [{ organization: { name: 'asc' } }, { organizationId: 'asc' }],
      select: { organization: { select: { id: true, name: true } }, roles: true }
    }) : [];
    const activeOrganizationId = organizations.find(item => item.organization.id === session.activeOrganizationId)?.organization.id
      ?? organizations[0]?.organization.id ?? null;
    return { user: session.user, organizations, activeOrganizationId };
  }

  async profile(req: Request, input: NameInput) {
    const { userId } = await this.identify(req);
    return this.db.user.update({ where: { id: userId }, data: { name: input.name }, select: visibleUser });
  }

  async startGoogle(res: Response) {
    if (!config.GOOGLE_CLIENT_ID) throw new BadRequestException('Google sign-in is currently unavailable.');
    const state = secret();
    const { codeVerifier, codeChallenge } = await this.google.generateCodeVerifierAsync();
    res.cookie(oauthCookie, state + '.' + codeVerifier, { ...cookieOptions, maxAge: 600000 });
    res.redirect(this.google.generateAuthUrl({ scope: ['openid', 'email', 'profile'], state, code_challenge: codeChallenge,
      code_challenge_method: 'S256' as import('google-auth-library').CodeChallengeMethod }));
  }

  async finishGoogle(req: Request, res: Response, state: unknown, code: unknown) {
    const stored = req.cookies[oauthCookie] as unknown;
    res.clearCookie(oauthCookie, cookieOptions);
    const [expected, codeVerifier] = typeof stored === 'string' ? stored.split('.') : [];
    if (!config.GOOGLE_CLIENT_ID || typeof state !== 'string' || state !== expected || !codeVerifier || typeof code !== 'string' || code.length > 2048) {
      throw new BadRequestException('Google sign-in expired. Try again.');
    }
    const { tokens } = await this.google.getToken({ code, codeVerifier });
    if (!tokens.id_token) throw new UnauthorizedException();
    const identity = (await this.google.verifyIdToken({ idToken: tokens.id_token, audience: config.GOOGLE_CLIENT_ID })).getPayload();
    if (!identity?.email || !identity.email_verified) throw new UnauthorizedException();
    const user = await this.db.transaction(async tx => {
      const existing = await tx.user.findUnique({ where: { googleId: identity.sub } });
      if (existing) return existing;
      const email = identity.email!.toLowerCase();
      if (await tx.user.findUnique({ where: { email } })) throw new ConflictException('Sign in using your existing credentials.');
      return tx.user.create({ data: { email, googleId: identity.sub, name: identity.name?.trim().slice(0, 100) || email, verifiedAt: new Date() } });
    });
    await this.issue(user.id, user.authVersion, req, res);
    res.redirect('/app');
  }
}

@ApiTags('Authentication')
@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Get('providers') providers() { return { google: Boolean(config.GOOGLE_CLIENT_ID) }; }
  @Post('register') register(@Body() input: RegisterInput) { return this.auth.register(input); }
  @Post('login') @HttpCode(200) login(@Body() input: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(input, req, res);
  }
  @Post('logout') @HttpCode(200) @ApiCookieAuth() logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req, res);
  }
  @Post('verify') @HttpCode(200) verify(@Body() input: ResetInput) { return this.auth.consume(input.token, 'VERIFY', input.password); }
  @Post('resend') @HttpCode(200) resend(@Body() input: EmailInput) { return this.auth.requestLink(input.email, 'VERIFY'); }
  @Post('forgot') @HttpCode(200) forgot(@Body() input: EmailInput) { return this.auth.requestLink(input.email, 'RESET'); }
  @Post('reset') @HttpCode(200) reset(@Body() input: ResetInput) { return this.auth.consume(input.token, 'RESET', input.password); }
  @Get('me') @ApiCookieAuth() me(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.auth.me(req, res); }
  @Post('profile') @HttpCode(200) @ApiCookieAuth() profile(@Req() req: Request, @Body() input: NameInput) { return this.auth.profile(req, input); }
  @Get('google') google(@Res() res: Response) { return this.auth.startGoogle(res); }
  @Get('google/callback') async callback(@Req() req: Request, @Res() res: Response, @Query('state') state: unknown, @Query('code') code: unknown) {
    try { await this.auth.finishGoogle(req, res, state, code); }
    catch { res.redirect('/login?error=google'); }
  }
}

@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
