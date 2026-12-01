import { AsyncLocalStorage } from 'async_hooks';

type AsyncLocalStorageType = {
    correlationId: string;
};

export const asyncLocalStorage = new AsyncLocalStorage<AsyncLocalStorageType>();

export const getCorrelationId = () => asyncLocalStorage.getStore()?.correlationId || 'none';
