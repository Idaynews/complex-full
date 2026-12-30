import { menuOrdersController } from './restaurant/menuOrdersController.ts';
import { tablesStocksController } from './restaurant/tablesStocksController.ts';
import { staffCustomersReservationsController } from './restaurant/staffCustomersReservationsController.ts';
import { financeSettingsController } from './restaurant/financeSettingsController.ts';
import { fneAccountingController } from './restaurant/fneAccountingController.ts';
import { managementDiagnosticController } from './restaurant/managementDiagnosticController.ts';

export const restaurantController = {
  ...menuOrdersController,
  ...tablesStocksController,
  ...staffCustomersReservationsController,
  ...financeSettingsController,
  ...fneAccountingController,
  ...managementDiagnosticController,
};
