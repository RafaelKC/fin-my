import type { Preferencias } from '../i18n/preferencias';

/** Formas de contracts/openapi.yaml (`SessionResponse`, `UserDto`, `TenantDto`). */
export interface UserDto {
  id: string;
  name: string;
  email: string;
  /** Preferências de exibição (idioma, formato de data, separador decimal); servidor antigo não manda. */
  preferences?: Preferencias;
}

export interface TenantDto {
  id: string;
  name: string;
  role: 'owner';
}

export interface SessionResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  user: UserDto;
  tenant: TenantDto;
}
