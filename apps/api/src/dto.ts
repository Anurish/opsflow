import { Role } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const email = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value;

export class EmailInput {
  @ApiProperty() @Transform(email) @IsEmail() @MaxLength(254) email!: string;
}
export class LoginInput extends EmailInput {
  @ApiProperty({ minLength: 12, format: 'password' }) @IsString() @Length(12, 128) password!: string;
}
export class RegisterInput extends LoginInput {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 100) name!: string;
}
export class TokenInput {
  @ApiProperty() @IsString() @Matches(/^[\w-]{43}$/) token!: string;
}
export class ResetInput extends TokenInput {
  @ApiProperty({ minLength: 12, format: 'password' }) @IsString() @Length(12, 128) password!: string;
}
export class NameInput {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 100) name!: string;
}
export class RolesInput {
  @ApiProperty({ enum: Role, isArray: true }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsEnum(Role, { each: true }) roles!: Role[];
}
export class InviteInput extends RolesInput {
  @ApiProperty() @Transform(email) @IsEmail() @MaxLength(254) email!: string;
}
export class MemberInput extends PartialType(RolesInput, { skipNullProperties: false }) {
  @ApiPropertyOptional({ nullable: true }) @ValidateIf((_, value) => value !== undefined && value !== null) @IsUUID() departmentId?: string | null;
}
export class ListInput {
  @ApiPropertyOptional({ default: 1 }) @ValidateIf((_, value) => value !== undefined) @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @ApiPropertyOptional({ default: 10 }) @ValidateIf((_, value) => value !== undefined) @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 10;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?: string;
  @ApiPropertyOptional({ enum: ['asc', 'desc'] }) @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'asc';
  get offset() { return (this.page - 1) * this.limit; }
}
export class MemberListInput extends ListInput {
  @ApiPropertyOptional({ enum: Role }) @IsOptional() @IsEnum(Role) role?: Role;
}
export class InvitationListInput extends ListInput {
  @ApiPropertyOptional({ enum: ['pending', 'accepted', 'expired', 'revoked'] }) @IsOptional() @IsIn(['pending', 'accepted', 'expired', 'revoked'])
  status?: 'pending' | 'accepted' | 'expired' | 'revoked';
}
export const page = <T>(items: T[], total: number, filters: ListInput) => ({
  items, total, page: filters.page, limit: filters.limit
});
