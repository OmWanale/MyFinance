export function createDashboardController(dashboardService) {
  return {
    overview: async (req, res, next) => {
      try {
        const data = await dashboardService.getOverview(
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
    }
  };
}
