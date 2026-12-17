import { TypeOrmModuleOptions } from '@nestjs/typeorm';

export type DatabaseConnectionOptions = {
  host: string;
  port: number;
  username: string;
  password?: string;
  database: string;
  entities?: TypeOrmModuleOptions['entities'];
  migrations?: TypeOrmModuleOptions['migrations'];
  logging?: TypeOrmModuleOptions['logging'];
};

/**
 * Production never logs SQL or bound parameters, even when a caller asks for
 * verbose logging: only error, warning and migration messages are allowed.
 */
const resolveLogging = (
  logging: TypeOrmModuleOptions['logging'],
  nodeEnv: string | undefined,
): TypeOrmModuleOptions['logging'] => {
  if (nodeEnv !== 'production') return logging ?? false;
  if (logging === true || logging === 'all') return ['error'];
  if (Array.isArray(logging)) {
    return logging.filter(
      (level) =>
        level === 'error' || level === 'warn' || level === 'migration',
    );
  }
  return false;
};

export const buildTypeOrmOptions = (
  config: DatabaseConnectionOptions,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): TypeOrmModuleOptions => ({
  type: 'postgres',
  host: config.host,
  port: config.port,
  username: config.username,
  password: config.password,
  database: config.database,
  synchronize: false,
  entities: config.entities ?? ['dist/**/*.entity{.ts,.js}'],
  migrations: config.migrations ?? ['dist/database/migrations/*{.ts,.js}'],
  logging: resolveLogging(config.logging, nodeEnv),
  extra: {
    max: 20,
    min: 5,
    idleTimeoutMillis: 30000,
  },
  retryAttempts: 5,
  retryDelay: 3000,
});
