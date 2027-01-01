import { AppError } from "../middleware/error-handler.js";
import {
  serializeCategoryDto,
  serializeCategorySnapshot
} from "../repositories/finance-serializers.js";

export function createCategoryService(repos) {
  return {
    async listCategories(userId, { type, includeArchived = true } = {}) {
      await repos.categories.ensureDefaultsForUser(userId);
      const categories = await repos.categories.listByUser(userId, {
        type,
        includeArchived
      });
      return {
        items: categories.map(serializeCategoryDto)
      };
    },

    async createCategory(userId, input) {
      await repos.categories.ensureDefaultsForUser(userId);

      const existing = await repos.categories.findByTypeAndNameForUser(
        userId,
        input.type,
        input.name
      );
      if (existing) {
        throw new AppError(
          409,
          "CATEGORY_NAME_EXISTS",
          `A ${input.type.toLowerCase()} category with this name already exists.`
        );
      }

      return repos.runInTransaction(async (tx) => {
        let created;
        try {
          created = await tx.categories.create({
            userId,
            name: input.name,
            type: input.type
          });
        } catch (err) {
          if (err && typeof err === "object" && err.code === "P2002") {
            throw new AppError(
              409,
              "CATEGORY_NAME_EXISTS",
              `A ${input.type.toLowerCase()} category with this name already exists.`
            );
          }
          throw err;
        }

        await tx.audit.record({
          userId,
          entityType: "CATEGORY",
          entityId: created.id,
          action: "CREATE",
          beforeState: null,
          afterState: serializeCategorySnapshot(created)
        });

        return serializeCategoryDto(created);
      });
    },

    async updateCategory(userId, categoryId, input) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.categories.findByIdForUser(userId, categoryId);
        if (!existing) {
          throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.");
        }

        if (input.name && input.name !== existing.name) {
          const duplicate = await tx.categories.findByTypeAndNameForUser(
            userId,
            existing.type,
            input.name
          );
          if (duplicate && duplicate.id !== existing.id) {
            throw new AppError(
              409,
              "CATEGORY_NAME_EXISTS",
              `A ${existing.type.toLowerCase()} category with this name already exists.`
            );
          }
        }

        const updateData = {};
        if (input.name !== undefined) updateData.name = input.name;
        if (input.isArchived !== undefined) {
          updateData.isArchived = input.isArchived;
        }

        const updated = await tx.categories.update(
          userId,
          existing.id,
          updateData
        );

        await tx.audit.record({
          userId,
          entityType: "CATEGORY",
          entityId: updated.id,
          action:
            input.isArchived === true && !existing.isArchived
              ? "ARCHIVE"
              : "UPDATE",
          beforeState: serializeCategorySnapshot(existing),
          afterState: serializeCategorySnapshot(updated)
        });

        return serializeCategoryDto(updated);
      });
    },

    async archiveCategory(userId, categoryId) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.categories.findByIdForUser(userId, categoryId);
        if (!existing) {
          throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.");
        }

        if (existing.isArchived) {
          return serializeCategoryDto(existing);
        }

        const updated = await tx.categories.update(userId, existing.id, {
          isArchived: true
        });

        await tx.audit.record({
          userId,
          entityType: "CATEGORY",
          entityId: updated.id,
          action: "ARCHIVE",
          beforeState: serializeCategorySnapshot(existing),
          afterState: serializeCategorySnapshot(updated)
        });

        return serializeCategoryDto(updated);
      });
    }
  };
}
