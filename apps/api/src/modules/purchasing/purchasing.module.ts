import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { GoodsReceiptsController, SuppliersController } from './purchasing.controller';
import { PurchasingService } from './purchasing.service';

@Module({
  imports: [InventoryModule],
  controllers: [SuppliersController, GoodsReceiptsController],
  providers: [PurchasingService],
})
export class PurchasingModule {}
