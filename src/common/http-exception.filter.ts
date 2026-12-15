import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const payload = exception instanceof HttpException ? exception.getResponse() : undefined;
    const message = status >= 500 ? 'Service indisponible ou erreur interne' : typeof payload === 'string' ? payload : (payload as {message?: string | string[]} | undefined)?.message ?? 'Requête invalide';
    response.status(status).json({ statusCode: status, message, timestamp: new Date().toISOString() });
  }
}
