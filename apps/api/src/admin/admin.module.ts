import { OverviewController } from './overview.controller';
import { Module } from '@nestjs/common';
import { SecretsController } from './secrets.controller';
import { TextsController } from './texts.controller';
import { AuthModule } from '../auth/auth.module';
import { AdminController } from './admin.controller';
import { SystemController } from './system.controller';
import { AndroidAppController } from './android-app.controller';

@Module({ imports: [AuthModule], controllers: [AdminController, SystemController, SecretsController, AndroidAppController, OverviewController, TextsController] })
export class AdminModule {}
