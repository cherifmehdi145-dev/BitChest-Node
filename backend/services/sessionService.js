const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const REFRESH_COOKIE_NAME = "bitchest_refresh";

const ACCESS_TOKEN_LIFETIME = "15m";
const BROWSER_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const REMEMBER_ME_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function getCookieOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/api/auth",
    };
}

function createRefreshToken() {
    return crypto.randomBytes(48).toString("base64url");
}

function hashRefreshToken(token) {
    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
}

function createAccessToken(user, sessionId) {
    const secret = process.env.JWT_SECRET;

    if (typeof secret !== "string" || secret.length < 64) {
        throw new Error("JWT_SECRET is missing or too short.");
    }

    return jwt.sign(
        {
            roles: user.roles,
            mustChangePassword: user.mustChangePassword === true,
            sid: sessionId,
        },
        secret,
        {
            subject: user._id.toString(),
            expiresIn: ACCESS_TOKEN_LIFETIME,
        }
    );
}

async function createSession(user, rememberMe, res) {
    const persistent = rememberMe === true;

    const now = Date.now();

    const sessionLifetime = persistent
        ? REMEMBER_ME_MAX_AGE_MS
        : BROWSER_SESSION_MAX_AGE_MS;

    const refreshToken = createRefreshToken();
    const sessionId = crypto.randomUUID();

    const session = {
        sessionId,
        refreshTokenHash: hashRefreshToken(refreshToken),
        expiresAt: new Date(now + sessionLifetime),
        rememberMe: persistent,
        createdAt: new Date(now),
    };

    if (!Array.isArray(user.sessions)) {
        user.sessions = [];
    }

    user.sessions.push(session);
    await user.save();

    const cookieOptions = getCookieOptions();

    if (persistent) {
        cookieOptions.maxAge = REMEMBER_ME_MAX_AGE_MS;
    }

    res.cookie(
        REFRESH_COOKIE_NAME,
        refreshToken,
        cookieOptions
    );

    const accessToken = createAccessToken(user, sessionId);

    return {
        token: accessToken,
        sessionId,
    };
}

function setRefreshCookie(res, refreshToken, rememberMe, maxAge) {
    const cookieOptions = getCookieOptions();

    if (rememberMe === true) {
        cookieOptions.maxAge =
            typeof maxAge === "number"
                ? maxAge
                : REMEMBER_ME_MAX_AGE_MS;
    }

    res.cookie(
        REFRESH_COOKIE_NAME,
        refreshToken,
        cookieOptions
    );
}

function clearRefreshCookie(res) {
    res.clearCookie(
        REFRESH_COOKIE_NAME,
        getCookieOptions()
    );
}

module.exports = {
    REFRESH_COOKIE_NAME,
    BROWSER_SESSION_MAX_AGE_MS,
    REMEMBER_ME_MAX_AGE_MS,
    hashRefreshToken,
    createAccessToken,
    createSession,
    setRefreshCookie,
    clearRefreshCookie,
};