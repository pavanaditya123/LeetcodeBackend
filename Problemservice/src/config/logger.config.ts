import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { serverConfig } from '.';
import { getCorrelationId } from '../utils/helpers/request.helpers';

const transports: winston.transport[] = [new winston.transports.Console()];
if (serverConfig.LOG_TO_FILE) {
    transports.push(new DailyRotateFile({
        filename: 'logs/%DATE%-app.log',
        datePattern: 'YYYY-MM-DD',
        maxSize: '20m',
        maxFiles: '14d',
    }));
}

const logger = winston.createLogger({
    level: serverConfig.LOG_LEVEL,
    silent: serverConfig.NODE_ENV === 'test',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'MM-DD-YYYY HH:mm:ss' }),
        winston.format.printf(({ level, message, timestamp, ...data }) =>
            JSON.stringify({ level, message, timestamp, correlationId: getCorrelationId(), data })),
    ),
    transports,
});

export default logger;
