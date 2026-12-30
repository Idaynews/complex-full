import { Router } from 'express';
import { registerHotelStaysAndFinanceRoutes } from './hotel/staysAndFinanceRoutes.ts';
import { registerHotelSuiteRoutes } from './hotel/suiteRoutes.ts';
import { registerHotelWorkspaceAndOpsRoutes } from './hotel/workspaceAndOpsRoutes.ts';
import { registerHotelCrmProRoutes } from './hotel/crmProRoutes.ts';

export const hotelRouter = Router();

registerHotelStaysAndFinanceRoutes(hotelRouter);
registerHotelSuiteRoutes(hotelRouter);
registerHotelWorkspaceAndOpsRoutes(hotelRouter);
registerHotelCrmProRoutes(hotelRouter);
