export function createCategoryController(categoryService) {
  return {
    list: async (req, res, next) => {
      try {
        const type =
          req.query.type === "INCOME" || req.query.type === "EXPENSE"
            ? req.query.type
            : undefined;
        const includeArchived = req.query.includeArchived !== "false";
        const data = await categoryService.listCategories(req.user.id, {
          type,
          includeArchived
        });
        return res.status(200).json({
          success: true,
          data,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    create: async (req, res, next) => {
      try {
        const category = await categoryService.createCategory(
          req.user.id,
          req.validatedBody
        );
        return res.status(201).json({
          success: true,
          data: { category },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    update: async (req, res, next) => {
      try {
        const category = await categoryService.updateCategory(
          req.user.id,
          req.params.id,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          data: { category },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    archive: async (req, res, next) => {
      try {
        const category = await categoryService.archiveCategory(
          req.user.id,
          req.params.id
        );
        return res.status(200).json({
          success: true,
          data: { category },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}
