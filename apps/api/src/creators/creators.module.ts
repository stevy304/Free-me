import { Module } from '@nestjs/common';
import { AdminCreatorsController, CreatorsController } from './creators.controller';

@Module({ controllers: [CreatorsController, AdminCreatorsController] })
export class CreatorsModule {}
