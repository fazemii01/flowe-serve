import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CheckinController } from './checkin.controller';
import { GuestsController } from './guests.controller';
import { GuestsService } from './guests.service';

@Module({
  imports: [AuthModule],
  controllers: [GuestsController, CheckinController],
  providers: [GuestsService],
})
export class GuestsModule {}
