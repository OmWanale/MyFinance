export function createBudgetController(budgetService) {
  return {
    list: async (req, res, next) => {
      try {
        const includeArchived = req.query.includeArchived !== "false";
        const data = await budgetService.listBudgets(req.user.id, {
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

    getById: async (req, res, next) => {
      try {
        const data = await budgetService.getBudgetDetails(
          req.user.id,
          req.params.id
        );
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
        const budget = await budgetService.createBudget(
          req.user.id,
          req.validatedBody
        );
        return res.status(201).json({
          success: true,
          data: { budget },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    update: async (req, res, next) => {
      try {
        const budget = await budgetService.updateBudget(
          req.user.id,
          req.params.id,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          data: { budget },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    remove: async (req, res, next) => {
      try {
        const permanent = req.query.permanent === "true";
        const data = await budgetService.deleteOrArchiveBudget(
          req.user.id,
          req.params.id,
          { permanent }
        );
        return res.status(200).json({
          success: true,
          data,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}
