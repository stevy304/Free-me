import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { SeriesController } from './series.controller';
import { HomeController } from './home.controller';
import { NextController } from './next.controller';
import { RecommendController } from '../recommend/recommend.controller';
import { RecommendReportController } from '../recommend/report.controller';

@Module({ controllers: [CatalogController, HomeController, NextController, RecommendController, RecommendReportController, SeriesController] })
export class CatalogModule {}
