import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { HealthController } from '../src/modules/health/health.controller';
import { HealthService } from '../src/modules/health/health.service';
import { configureApp } from '../src/bootstrap';
import { validateEnvironment } from '../src/config/environment';
describe('Health API (mock dependencies)', () => {
  let app: INestApplication;
  const isReady = jest.fn();
  beforeAll(async () => {
    const module = await Test.createTestingModule({controllers:[HealthController],providers:[{provide:HealthService,useValue:{isReady}}]}).compile();
    app = module.createNestApplication();
    configureApp(app, validateEnvironment({NODE_ENV:'test',DATABASE_URL:'postgresql://localhost/test',REDIS_URL:'redis://localhost',SWAGGER_ENABLED:'false'}));
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  it('returns liveness', () => request(app.getHttpServer()).get('/api/v1/health/live').expect(200).expect({status:'ok',service:'kitunga-backend'}));
  it('returns readiness', () => {isReady.mockResolvedValue(true);return request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);});
  it('returns 503 when dependency fails', () => {isReady.mockResolvedValue(false);return request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);});
});
