import { existsSync, readdirSync } from 'fs';
import { dirname } from 'path';
import { buildDataSourceOptions } from './data-source';
import { buildTypeOrmOptions } from './database.config';

describe('Database Config', () => {
  describe('buildTypeOrmOptions', () => {
    it('should apply connection pool configuration with correct values', () => {
      const config = {
        host: 'localhost',
        port: 5432,
        username: 'testuser',
        password: 'testpass',
        database: 'testdb',
      };

      const options = buildTypeOrmOptions(config);

      expect(options.extra).toEqual({
        max: 20,
        min: 5,
        idleTimeoutMillis: 30000,
      });
    });

    it('should disable synchronize for migration-based schema management', () => {
      const config = {
        host: 'localhost',
        port: 5432,
        username: 'testuser',
        password: 'testpass',
        database: 'testdb',
      };

      const options = buildTypeOrmOptions(config);

      expect(options.synchronize).toBe(false);
    });

it('should configure retry attempts with delay', () => {
       const config = {
         host: 'localhost',
         port: 5432,
         username: 'testuser',
         password: 'testpass',
         database: 'testdb',
       };

       const options = buildTypeOrmOptions(config);

       expect(options.retryAttempts).toBe(5);
       expect(options.retryDelay).toBe(3000);
     });

    it('should use provided database connection configuration', () => {
      const config = {
        host: 'db.example.com',
        port: 5433,
        username: 'dbuser',
        password: 'secret',
        database: 'production_db',
      };

      const options = buildTypeOrmOptions(config);

      expect(options.host).toBe('db.example.com');
      expect(options.port).toBe(5433);
      expect(options.username).toBe('dbuser');
      expect(options.password).toBe('secret');
      expect(options.database).toBe('production_db');
    });

    it('should set correct entity and migration paths for production', () => {
      const config = {
        host: 'localhost',
        port: 5432,
        username: 'testuser',
        password: 'testpass',
        database: 'testdb',
      };

      const options = buildTypeOrmOptions(config);

      expect(options.entities).toEqual(['dist/**/*.entity{.ts,.js}']);
      expect(options.migrations).toEqual(['dist/database/migrations/*{.ts,.js}']);
    });
  });
});

describe('logging and synchronize safety', () => {
  const base = {
    host: 'localhost',
    port: 5432,
    username: 'u',
    database: 'd',
  };

  it('keeps verbose logging in development', () => {
    const options = buildTypeOrmOptions(
      { ...base, logging: true },
      'development',
    );

    expect(options.logging).toBe(true);
    expect(options.synchronize).toBe(false);
  });

  it('never logs queries in production', () => {
    expect(
      buildTypeOrmOptions({ ...base, logging: true }, 'production').logging,
    ).toEqual(['error']);
    expect(
      buildTypeOrmOptions(
        { ...base, logging: ['query', 'warn'] },
        'production',
      ).logging,
    ).toEqual(['warn']);
    expect(buildTypeOrmOptions(base, 'production').logging).toBe(false);
    expect(buildTypeOrmOptions(base, 'production').synchronize).toBe(false);
  });
});

describe('migration data source', () => {
  it('reads the same variables as the application', () => {
    const options = buildDataSourceOptions({
      DB_HOST: 'db.internal',
      DB_PORT: '6543',
      DB_USERNAME: 'app',
      DB_DATABASE: 'appdb',
    }) as unknown as Record<string, unknown>;

    expect(options).toMatchObject({
      host: 'db.internal',
      port: 6543,
      username: 'app',
      database: 'appdb',
      synchronize: false,
    });
  });

  it('points at a migrations directory that has migrations', () => {
    const [pattern] = buildDataSourceOptions({}).migrations as string[];
    const directory = dirname(pattern);

    expect(existsSync(directory)).toBe(true);
    expect(readdirSync(directory).length).toBeGreaterThan(0);
  });
});
