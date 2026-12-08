import { inject, injectable } from "inversify"

import fs from "fs"
import path from "path"

import BetterSqlite3 from "better-sqlite3"

import type { Database } from "better-sqlite3"

import { Umzug } from "umzug"


@injectable()
class SchemaService {

    private database?: Database

    public constructor(
        @inject("databasePath") private readonly databasePath: string
    ) {}

    public async load(): Promise<Database> {

        if (this.database) {
            return this.database
        }

        if (this.databasePath !== ":memory:") {
            fs.mkdirSync(path.dirname(this.databasePath), {
                recursive: true
            })
        }

        const database = new BetterSqlite3(this.databasePath)

        try {

            database.pragma("busy_timeout = 5000")
            database.pragma("foreign_keys = ON")

            if (this.databasePath !== ":memory:") {
                database.pragma("journal_mode = WAL")
                database.pragma("synchronous = NORMAL")
            }

            this.database = database

            await this.runMigrations()

            return database

        } catch (error) {

            database.close()
            this.database = undefined

            throw error

        }

    }

    public getDatabase(): Database {

        if (!this.database) {
            throw new Error("Database has not been loaded")
        }

        return this.database

    }

    public async runMigrations(): Promise<void> {

        const database = this.getDatabase()

        database.exec(`
            CREATE TABLE IF NOT EXISTS schema_migration (
                name TEXT PRIMARY KEY NOT NULL
            )
        `)

        const umzug = new Umzug({
            migrations: { glob: "db-migrations/*.cjs" },
            context: database,
            storage: {

                async executed(): Promise<string[]> {

                    const rows = database.prepare(`
                        SELECT name
                        FROM schema_migration
                        ORDER BY name
                    `).all() as { name: string }[]

                    return rows.map(row => row.name)

                },

                async logMigration({ name }): Promise<void> {

                    database.prepare(`
                        INSERT INTO schema_migration (name)
                        VALUES (?)
                    `).run(name)

                },

                async unlogMigration({ name }): Promise<void> {

                    database.prepare(`
                        DELETE FROM schema_migration
                        WHERE name = ?
                    `).run(name)

                }

            },
            logger: undefined
        })

        await umzug.up()

    }

    public transaction<T>(callback: () => T): T {

        const database = this.getDatabase()

        return database.transaction(callback)()

    }

    public close(): void {

        if (!this.database) {
            return
        }

        if (this.databasePath !== ":memory:") {
            this.database.pragma("wal_checkpoint(TRUNCATE)")
        }

        this.database.close()
        this.database = undefined

    }

}

export {
    SchemaService
}