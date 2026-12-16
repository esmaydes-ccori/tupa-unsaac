const dashboardService = require('../services/dashboardService');

async function estadisticas(req, res, next) {
  try {
    const data = await dashboardService.estadisticas();
    res.json(data);
  } catch (error) {
    next(error);
  }
}

module.exports = { estadisticas };
