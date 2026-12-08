import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { AnimationRepository } from "../../src/repository/animation-repository.js"


describe("AnimationRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: AnimationRepository

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<AnimationRepository>("AnimationRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when an animation does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates an animation", () => {
        const animation = repository.put({
            content: "<svg></svg>",
            cid: "test-cid"
        })

        assert.ok(animation._id)
        assert.ok(animation.dateCreated)
        assert.ok(animation.lastUpdated)
        assert.equal(animation.content, "<svg></svg>")
        assert.equal(animation.cid, "test-cid")
    })

    it("retrieves a saved animation", () => {
        const animation = repository.put({
            content: "<svg></svg>",
            cid: "test-cid"
        })

        const saved = repository.get(animation._id!)

        assert.deepEqual(saved, animation)
    })

    it("preserves an explicitly assigned id", () => {
        const animation = repository.put({
            _id: "animation-1",
            content: "<svg></svg>",
            cid: "test-cid"
        })

        assert.equal(animation._id, "animation-1")
    })

    it("updates an existing animation", () => {
        const animation = repository.put({
            content: "<svg></svg>",
            cid: "original-cid"
        })

        animation.content = "<svg>updated</svg>"
        animation.cid = "updated-cid"

        repository.put(animation)

        const saved = repository.get(animation._id!)

        assert.equal(saved?.content, "<svg>updated</svg>")
        assert.equal(saved?.cid, "updated-cid")
    })

    it("preserves the original creation date when updating", () => {
        const animation = repository.put({
            content: "<svg></svg>",
            cid: "original-cid",
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        animation.cid = "updated-cid"
        animation.dateCreated = "2026-01-01T00:00:00.000Z"

        const updated = repository.put(animation)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const animation = repository.put({
            content: "<svg></svg>",
            cid: "original-cid"
        })

        schemaService.getDatabase().prepare(`
            UPDATE animation
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", animation._id)

        animation.cid = "updated-cid"

        const updated = repository.put(animation)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("commits an animation created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                _id: "animation-1",
                content: "<svg></svg>",
                cid: "test-cid"
            })
        })

        assert.ok(repository.get("animation-1"))
    })

    it("rolls back an animation created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    _id: "animation-1",
                    content: "<svg></svg>",
                    cid: "test-cid"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("animation-1"), undefined)
    })

    it("rolls back changes to an existing animation", () => {
        const animation = repository.put({
            content: "<svg></svg>",
            cid: "original-cid"
        })

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...animation,
                    cid: "updated-cid"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(animation._id!), animation)
    })

})