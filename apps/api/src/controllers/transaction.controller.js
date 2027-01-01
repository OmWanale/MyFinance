export function createTransactionController(transactionService) {
  return {
    list: async (req, res, next) => {
      try {
        const data = await transactionService.listTransactions(
          req.user.id,
          req.validatedQuery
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

    getById: async (req, res, next) => {
      try {
        const transaction = await transactionService.getTransactionById(
          req.user.id,
          req.params.id
        );
        return res.status(200).json({
          success: true,
          data: { transaction },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    create: async (req, res, next) => {
      try {
        const transaction = await transactionService.createTransaction(
          req.user.id,
          req.validatedBody
        );
        return res.status(201).json({
          success: true,
          data: { transaction },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    update: async (req, res, next) => {
      try {
        const transaction = await transactionService.updateTransaction(
          req.user.id,
          req.params.id,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          data: { transaction },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    remove: async (req, res, next) => {
      try {
        const result = await transactionService.deleteTransaction(
          req.user.id,
          req.params.id
        );
        return res.status(200).json({
          success: true,
          data: result,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}
