import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { HttpExceptionFilter } from './common/http-exception.filter';
import type { Environment } from './config/environment';
export function configureApp(app: INestApplication, env: Environment) {
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.enableCors({ origin: env.corsOrigins, credentials: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  if (env.swaggerEnabled) {
    const config = new DocumentBuilder().setTitle('Kitunga Market API').setDescription('API centrale Kitunga').setVersion('0.3.0-alpha.38').addBearerAuth().build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
}
