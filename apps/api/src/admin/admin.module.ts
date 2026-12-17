import { OverviewController } from './overview.controller';
import { CostsController } from './costs.controller';
import { Module } from '@nestjs/common';
import { SecretsController } from './secrets.controller';
import { TextsController } from './texts.controller';
import { AdNetworksController } from './ad-networks.controller';
import { AuthModule } from '../auth/auth.module';
import { AdminController } from './admin.controller';
import { SystemController } from './system.controller';
import { AndroidAppController } from './android-app.controller';

@Module({ imports: [AuthModule], controllers: [AdminController, SystemController, SecretsController, AndroidAppController, OverviewController, CostsController, TextsController, AdNetworksController] })
export class AdminModule {}
