const jwt = require("jsonwebtoken");
const User = require("../models/User");

async function authenticateToken(req, res, next) {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Authentication required."
        });
    }

    const token = authorization.slice(7).trim();

    if (!token) {
        return res.status(401).json({
            message: "Authentication required."
        });
    }

    try {
        const secret = process.env.JWT_SECRET;

        if (typeof secret !== "string" || secret.length < 64) {
            console.error("JWT_SECRET is missing or too short.");

            return res.status(500).json({
                message: "Authentication is not configured correctly."
            });
        }

        const decoded = jwt.verify(token, secret);

        // New access tokens must be linked to a server-side session.
        if (
            typeof decoded.sub !== "string" ||
            typeof decoded.sid !== "string" ||
            !decoded.sid
        ) {
            return res.status(401).json({
                message: "Invalid authentication session."
            });
        }

        // Load the active account and its sessions.
        const user = await User.findOne({
            _id: decoded.sub,
            isActive: true
        }).select("_id roles mustChangePassword +sessions");

        if (!user) {
            return res.status(401).json({
                message: "Account is inactive or no longer exists."
            });
        }

        // Confirm that this exact session still exists and is valid.
        const activeSession = user.sessions.find((session) =>
            session.sessionId === decoded.sid &&
            session.expiresAt &&
            new Date(session.expiresAt).getTime() > Date.now()
        );

        if (!activeSession) {
            return res.status(401).json({
                message: "Your session has expired or been revoked. Please sign in again."
            });
        }

        req.user = {
            id: user._id.toString(),
            roles: user.roles,
            mustChangePassword: user.mustChangePassword === true,
            sessionId: activeSession.sessionId
        };

        return next();

    } catch (error) {
        if (
            error.name === "JsonWebTokenError" ||
            error.name === "TokenExpiredError" ||
            error.name === "NotBeforeError"
        ) {
            return res.status(401).json({
                message: "Invalid or expired authentication token."
            });
        }

        console.error("Authentication error:", error.message);

        return res.status(500).json({
            message: "An unexpected authentication error occurred."
        });
    }
}

function requireRole(role) {
    return function (req, res, next) {
        if (!req.user || !req.user.roles.includes(role)) {
            return res.status(403).json({
                message: "You do not have permission to access this resource."
            });
        }

        return next();
    };
}

function requirePasswordChanged(req, res, next) {
    if (req.user && req.user.mustChangePassword) {
        return res.status(403).json({
            message: "You must change your password before accessing this resource.",
            code: "PASSWORD_CHANGE_REQUIRED"
        });
    }

    return next();
}

module.exports = {
    authenticateToken,
    requireRole,
    requirePasswordChanged
};
