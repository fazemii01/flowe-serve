import { SetMetadata } from '@nestjs/common';
import type { UserRole } from './auth.service';

export const ROLES_KEY = 'fg_roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
