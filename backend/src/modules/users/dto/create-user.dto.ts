import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { KeycloakRole } from '../../auth/roles.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export const MANAGEABLE_FINANCE_ROLES = [
  KeycloakRole.FINANCE_USER,
  KeycloakRole.FINANCE_ADMIN,
] as const;

export type ManageableFinanceRole = (typeof MANAGEABLE_FINANCE_ROLES)[number];

export class CreateUserDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nome: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sobrenome?: string;

  // O e-mail também é o login (username) no Keycloak
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  senhaTemporaria: string;

  @IsOptional()
  @IsIn(MANAGEABLE_FINANCE_ROLES)
  role?: ManageableFinanceRole;
}

export class UpdateUserDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nome: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sobrenome?: string;

  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsIn(MANAGEABLE_FINANCE_ROLES)
  role?: ManageableFinanceRole;

  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}

export class SetUserStatusDto {
  @IsBoolean()
  ativo: boolean;
}

export class ResetUserPasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  senhaTemporaria: string;
}
