import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { GuestbookModule } from './guestbook/guestbook.module';
import { GuestsModule } from './guests/guests.module';
import { InvitationsModule } from './invitations/invitations.module';
import { MediaModule } from './media/media.module';
import { PublicModule } from './public/public.module';
import { RsvpModule } from './rsvp/rsvp.module';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    AdminModule,
    InvitationsModule,
    GuestsModule,
    GuestbookModule,
    RsvpModule,
    PublicModule,
    MediaModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
