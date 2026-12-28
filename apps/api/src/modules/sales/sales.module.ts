import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { CashCountController, CustomersController, PosController, SalesController } from './sales.controller';
import { PosService } from './pos.service';
import { SalesService } from './sales.service';
import { CashCountService } from './cash-count.service';

@Module({
  imports: [InventoryModule],
  controllers: [PosController, CustomersController, SalesController, CashCountController],
  providers: [PosService, SalesService, CashCountService],
})
export class SalesModule {}
