const AppError = require('../utils/AppError');

const VALID_ROLES = new Set(['admin', 'ngo_coordinator', 'donor']);

function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required'));
    }

    if (!VALID_ROLES.has(req.user.role) || !allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          `Access denied for role '${req.user.role}'. Required role: ${allowedRoles.join(' or ')}`
        )
      );
    }

    return next();
  };
}

module.exports = authorize;
