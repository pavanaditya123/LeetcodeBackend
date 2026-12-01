import mongoose from 'mongoose';
import logger from './logger.config';
import { serverConfig } from '.';

export async function connectDB(url = serverConfig.DB_URL) {
    mongoose.connection.on('error', (err) => logger.error('MongoDB connection error', { err: String(err) }));
    mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
    await mongoose.connect(url, {
        maxPoolSize: serverConfig.MONGO_POOL_SIZE,
        serverSelectionTimeoutMS: 5_000,
    });
    logger.info('Connected to MongoDB', { maxPoolSize: serverConfig.MONGO_POOL_SIZE });
}

export async function disconnectDB() {
    await mongoose.disconnect();
}

export const isDBReady = () => mongoose.connection.readyState === 1;
