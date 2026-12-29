import assert from "node:assert"
import BetterSqlite3 from "better-sqlite3"
import type { Database } from "better-sqlite3"
import { OffchainBalanceRepository } from "../src/repository/offchain-balance-repository.js"
import { ContractType } from "../src/service/enums.js"

describe("OffchainBalanceRepository", () => {

    let database: Database
    let repository: OffchainBalanceRepository

    beforeEach(() => {

        database = new BetterSqlite3(":memory:")

        database.exec(`
            CREATE TABLE "offchain_balance" (
                "contractType" TEXT NOT NULL,
                "teamId" TEXT NOT NULL,
                "balance" TEXT NOT NULL DEFAULT '0',
                PRIMARY KEY ("contractType", "teamId")
            )
        `)

        repository = new OffchainBalanceRepository(database)

    })

    afterEach(() => {

        database.close()

    })

    describe("getBalanceByTeamIdAndContractType", () => {

        it("should return zero when a balance does not exist", () => {

            const balance = repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1")

            assert.equal(balance, "0")

        })

        it("should return an existing balance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

            const balance = repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1")

            assert.equal(balance, "100")

        })

        it("should maintain separate balances for different teams", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-2", 200n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")
            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-2"), "200")

        })

        it("should maintain separate balances for different contract types", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.EXPERIENCE, "team-1", 500n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")
            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.EXPERIENCE, "team-1"), "500")

        })

    })

    describe("getBalancesByTeamIdsAndContractType", () => {

        it("should return an empty map when no team IDs are provided", () => {

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [])

            assert.equal(balances.size, 0)

        })

        it("should return balances for multiple teams", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-2", 200n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-3", 300n)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1",
                "team-2",
                "team-3"
            ])

            assert.equal(balances.size, 3)
            assert.equal(balances.get("team-1"), 100n)
            assert.equal(balances.get("team-2"), 200n)
            assert.equal(balances.get("team-3"), 300n)

        })

        it("should return zero for teams without an existing balance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1",
                "team-2"
            ])

            assert.equal(balances.size, 2)
            assert.equal(balances.get("team-1"), 100n)
            assert.equal(balances.get("team-2"), 0n)

        })

        it("should only return balances for requested teams", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-2", 200n)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1"
            ])

            assert.equal(balances.size, 1)
            assert.equal(balances.get("team-1"), 100n)
            assert.equal(balances.has("team-2"), false)

        })

        it("should only return balances for the requested contract type", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.EXPERIENCE, "team-1", 500n)
            repository.adjustBalance(ContractType.EXPERIENCE, "team-2", 600n)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1",
                "team-2"
            ])

            assert.equal(balances.size, 2)
            assert.equal(balances.get("team-1"), 100n)
            assert.equal(balances.get("team-2"), 0n)

        })

        it("should handle duplicate team IDs", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1",
                "team-1"
            ])

            assert.equal(balances.size, 1)
            assert.equal(balances.get("team-1"), 100n)

        })

        it("should return negative balances", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -100n)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1"
            ])

            assert.equal(balances.get("team-1"), -100n)

        })

        it("should preserve precision for large balances", () => {

            const amount = 100000000000000000000000000001n

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", amount)

            const balances = repository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, [
                "team-1"
            ])

            assert.equal(balances.get("team-1"), amount)

        })

    })

    describe("adjustBalance", () => {

        it("should create a balance when one does not exist", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")

        })

        it("should increase an existing balance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 50n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "150")

        })

        it("should decrease an existing balance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -30n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "70")

        })

        it("should allow a balance to become negative", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -150n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "-50")

        })

        it("should allow an initial negative balance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -100n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "-100")

        })

        it("should increase a negative balance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 150n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "50")

        })

        it("should allow a balance to return to zero", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -100n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "0")

        })

        it("should not change an existing balance when the adjustment is zero", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 0n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")

        })

        it("should not create a record when the adjustment is zero", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 0n)

            const row = database.prepare(`
                SELECT COUNT(*) AS count
                FROM offchain_balance
            `).get() as {
                count: number
            }

            assert.equal(row.count, 0)

        })

        it("should preserve precision when adding large amounts", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100000000000000000000000000000n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 1n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100000000000000000000000000001")

        })

        it("should preserve precision when subtracting large amounts", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100000000000000000000000000000n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -99999999999999999999999999999n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "1")

        })

        it("should not create duplicate balance records", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 200n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-1", -50n)

            const row = database.prepare(`
                SELECT COUNT(*) AS count
                FROM offchain_balance
                WHERE contractType = ? AND teamId = ?
            `).get(ContractType.DIAMONDS, "team-1") as {
                count: number
            }

            assert.equal(row.count, 1)
            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "250")

        })

    })

    describe("persistence", () => {

        it("should retrieve an existing balance from a new repository instance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

            const secondRepository = new OffchainBalanceRepository(database)

            assert.equal(secondRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")

        })

        it("should retrieve adjustments made by another repository instance", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

            const secondRepository = new OffchainBalanceRepository(database)

            secondRepository.adjustBalance(ContractType.DIAMONDS, "team-1", 50n)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "150")

        })

    })

    describe("transactions", () => {

        it("should support adjustments within an existing transaction", () => {

            database.transaction(() => {

                repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
                repository.adjustBalance(ContractType.DIAMONDS, "team-2", 200n)

            })()

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")
            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-2"), "200")

        })

        it("should roll back adjustments to existing balances when an outer transaction fails", () => {

            repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)
            repository.adjustBalance(ContractType.DIAMONDS, "team-2", 200n)

            assert.throws(() => {

                database.transaction(() => {

                    repository.adjustBalance(ContractType.DIAMONDS, "team-1", -50n)
                    repository.adjustBalance(ContractType.DIAMONDS, "team-2", 50n)

                    throw new Error("Transaction failed")

                })()

            }, /Transaction failed/)

            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "100")
            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-2"), "200")

        })

        it("should roll back newly created balances when an outer transaction fails", () => {

            assert.throws(() => {

                database.transaction(() => {

                    repository.adjustBalance(ContractType.DIAMONDS, "team-1", 100n)

                    throw new Error("Transaction failed")

                })()

            }, /Transaction failed/)

            const row = database.prepare(`
                SELECT COUNT(*) AS count
                FROM offchain_balance
            `).get() as {
                count: number
            }

            assert.equal(row.count, 0)
            assert.equal(repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"), "0")

        })

    })

})