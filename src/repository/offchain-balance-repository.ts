import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { OffchainBalance } from "./dtos.js"

@injectable()
class OffchainBalanceRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public getBalanceByTeamIdAndContractType(contractType: string, teamId: string): string {

        const row = this.database.prepare(`
            SELECT *
            FROM offchain_balance
            WHERE contractType = ? AND teamId = ?
        `).get(contractType, teamId) as OffchainBalance | undefined

        return row?.balance ?? "0"
    }

    public getBalancesByTeamIdsAndContractType(contractType: string, teamIds: string[]): Map<string, bigint> {

        const balances = new Map<string, bigint>(
            teamIds.map(teamId => [teamId, 0n])
        )

        if (!teamIds.length) return balances

        const rows = this.database.prepare(`
            SELECT *
            FROM offchain_balance
            WHERE contractType = ?
            AND teamId IN (
                SELECT value FROM json_each(?)
            )
        `).all(contractType, JSON.stringify(teamIds)) as OffchainBalance[]

        for (const row of rows) {
            balances.set(row.teamId, BigInt(row.balance))
        }

        return balances
    }

    public adjustBalance(contractType: string, teamId: string, amount: bigint): void {

        if (amount == 0n) return

        this.database.transaction(() => {

            const balance = BigInt(this.getBalanceByTeamIdAndContractType(contractType, teamId)) + amount

            this.database.prepare(`
                INSERT INTO offchain_balance (
                    contractType,
                    teamId,
                    balance
                )
                VALUES (?, ?, ?)
                ON CONFLICT (contractType, teamId)
                DO UPDATE SET
                    balance = excluded.balance
            `).run(contractType, teamId, balance.toString())

        }).immediate()
    }
}

export {
    OffchainBalanceRepository
}