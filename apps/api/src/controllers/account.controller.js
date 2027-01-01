export function createAccountController(accountService) {
  return {
    list: async (req, res, next) => {
      try {
        const includeArchived = req.query.includeArchived !== "false";
        const data = await accountService.listAccounts(req.user.id, {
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
        const data = await accountService.getAccountDetails(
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
        const account = await accountService.createAccount(
          req.user.id,
          req.validatedBody
        );
        return res.status(201).json({
          success: true,
          data: { account },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    update: async (req, res, next) => {
      try {
        const account = await accountService.updateAccount(
          req.user.id,
          req.params.id,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          data: { account },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    },

    archive: async (req, res, next) => {
      try {
        const account = await accountService.archiveAccount(
          req.user.id,
          req.params.id
        );
        return res.status(200).json({
          success: true,
          data: { account },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}
