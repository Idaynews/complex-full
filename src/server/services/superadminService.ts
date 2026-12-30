import { SuperadminPlatformOpsBase } from './superadmin/platformOpsMethods.ts';

export class SuperadminService extends SuperadminPlatformOpsBase {}

export const superadminService = new SuperadminService();
