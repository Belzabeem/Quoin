import { join } from 'path';
import { DataSource, DataSourceOptions } from 'typeorm';
import { config } from 'dotenv';

config(); // Carga variables de .env

/**
 * Connection options for the TypeORM CLI. Variable names and defaults match the
 * application's data source, and the globs are resolved from this file so they
 * work both from `src` (ts-node) and from `dist`.
 */
export const buildDataSourceOptions = (
  env: NodeJS.ProcessEnv = process.env,
): DataSourceOptions => ({
  type: 'postgres',
  host: env.DB_HOST || 'localhost',
  port: Number(env.DB_PORT) || 5432,
  username: env.DB_USERNAME || env.DB_USER || 'postgres',
  password: env.DB_PASSWORD,
  database: env.DB_DATABASE || env.DB_NAME || 'stellara_workflows',
  synchronize: false,
  logging:
    env.NODE_ENV === 'development' ? true : ['error', 'warn', 'migration'],
  entities: [join(__dirname, '..', '**', '*.entity{.ts,.js}')],
  migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
  extra: {
    max: 20,
    min: 5,
    idleTimeoutMillis: 30000,
  },
});

export const AppDataSource = new DataSource(buildDataSourceOptions());
