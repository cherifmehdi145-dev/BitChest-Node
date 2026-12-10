const express = require("express");
const crypto = require("crypto");
const User = require("../models/User");
const { rateLimit } = require("express-rate-limit");

const {
    REFRESH_COOKIE_NAME,
    hashRefreshToken,
    createAccessToken,
    createSession,
    setRefreshCookie,
    clearRefreshCookie,
} = require("../services/sessionService");

const {
    authenticateToken,
} = require("../middleware/authMiddleware");


const {
    sendVerificationEmail,
    sendPasswordResetEmail,
    sendSecurityNotificationEmail
} = require("../services/emailService");

const PASSWORD_RESET_EXPIRY_MINUTES = 15;

const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many password reset requests. Please try again later."
    }
});

const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many password reset attempts. Please try again later."
    }
});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many login requests. Please try again in 15 minutes."
    }
});

const registrationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many registration requests. Please try again in 15 minutes."
    }
});

const emailVerificationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many email verification attempts. Please try again in 15 minutes."
    }
});

const router = express.Router();


const VERIFICATION_CODE_EXPIRY_MINUTES = 10;
const resendVerificationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many verification requests. Please try again later."
    }
});

function hashVerificationCode(code) {
    return crypto
        .createHash("sha256")
        .update(code)
        .digest("hex");
}


// --------------------------------------------------
// REGISTER
// --------------------------------------------------

router.post("/register", registrationLimiter, async (req, res) => {
    try {
        const firstName = typeof req.body.firstName === "string"
            ? req.body.firstName.trim()
            : "";

        const lastName = typeof req.body.lastName === "string"
            ? req.body.lastName.trim()
            : "";

        const email = typeof req.body.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";

        const password = typeof req.body.password === "string"
            ? req.body.password
            : "";

        if (!firstName || !lastName || !email || !password) {
            return res.status(400).json({
                message: "All fields are required."
            });
        }

        if (firstName.length > 100 || lastName.length > 100) {
            return res.status(400).json({
                message: "Names cannot exceed 100 characters."
            });
        }

        if (
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
            return res.status(400).json({
                message: "Please enter a valid email address."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: "Password must contain at least 8 characters."
            });
        }

        if (Buffer.byteLength(password, "utf8") > 72) {
            return res.status(400).json({
                message: "Password is too long."
            });
        }

        const existingUser = await User.findOne({ email });

        if (existingUser) {
            return res.status(409).json({
                message: "An account with this email address already exists."
            });
        }

        // Generate a cryptographically secure six-digit code.
        const verificationCode = crypto
            .randomInt(100000, 1000000)
            .toString();

        const verificationCodeHash = hashVerificationCode(
            verificationCode
        );

        const newUser = new User({
            firstName,
            lastName,
            email,
            password,
            roles: ["ROLE_CLIENT"],
            mustChangePassword: false,
            isActive: true,

            // New public registrations must verify their email.
            emailVerified: false,
            emailVerificationCodeHash: verificationCodeHash,
            emailVerificationExpiresAt: new Date(
                Date.now() +
                VERIFICATION_CODE_EXPIRY_MINUTES * 60 * 1000
            )
        });

        await newUser.save();

        // Send the verification email.
        try {
            await sendVerificationEmail({
                to: email,
                firstName,
                verificationCode
            });
        } catch (emailError) {
            console.error(
                "Verification email sending failed:",
                emailError.message
            );

            return res.status(503).json({
                message: "Your account was created, but the verification email could not be sent. Please try again later."
            });
        }

        return res.status(201).json({
            message: "Your account has been created. Please check your email for the verification code."
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: "An account with this email address already exists."
            });
        }

        if (error.name === "ValidationError") {
            return res.status(400).json({
                message: error.message
            });
        }

        console.error("Registration error:", error.message);

        return res.status(500).json({
            message: "An unexpected error occurred during registration."
        });
    }
});


// --------------------------------------------------
// VERIFY EMAIL
// --------------------------------------------------

router.post("/verify-email", emailVerificationLimiter, async (req, res) => {
    try {
        const email = typeof req.body.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";

        const code = typeof req.body.code === "string"
            ? req.body.code.trim()
            : "";

        if (!email || !code) {
            return res.status(400).json({
                message: "Email and verification code are required."
            });
        }

        if (
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            !/^\d{6}$/.test(code)
        ) {
            return res.status(400).json({
                message: "Invalid email address or verification code."
            });
        }

        const user = await User.findOneAndUpdate(
            {
                email,
                isActive: true,
                emailVerified: false,
                emailVerificationCodeHash: hashVerificationCode(code),
                emailVerificationExpiresAt: {
                    $gt: new Date()
                }
            },
            {
                $set: {
                    emailVerified: true
                },
                $unset: {
                    emailVerificationCodeHash: 1,
                    emailVerificationExpiresAt: 1
                }
            },
            {
                new: true,
                runValidators: true
            }
        );

        if (!user) {
            return res.status(400).json({
                message: "The verification code is invalid, expired, or has already been used."
            });
        }

        return res.json({
            message: "Your email address has been verified successfully. You can now sign in."
        });

    } catch (error) {
        console.error("Email verification error:", error.message);

        return res.status(500).json({
            message: "An unexpected error occurred during email verification."
        });
    }
});


// --------------------------------------------------
// RESEND EMAIL VERIFICATION CODE
// --------------------------------------------------

router.post(
    "/resend-verification",
    resendVerificationLimiter,
    async (req, res) => {
        try {
            const email = typeof req.body.email === "string"
                ? req.body.email.trim().toLowerCase()
                : "";

            if (
                !email ||
                email.length > 254 ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
            ) {
                return res.status(400).json({
                    message: "Please enter a valid email address."
                });
            }

            const user = await User.findOne({
                email,
                isActive: true,
                emailVerified: false
            });
                 
            console.log("[Password reset] Active account found:", Boolean(user));

            // Do not reveal whether an account exists.
            const genericMessage =
                "If an unverified account exists for this email address, a new verification code will be sent.";

            if (!user) {
                return res.json({
                    message: genericMessage
                });
            }

            const verificationCode = crypto
                .randomInt(100000, 1000000)
                .toString();

            user.emailVerificationCodeHash =
                hashVerificationCode(verificationCode);

            user.emailVerificationExpiresAt = new Date(
                Date.now() +
                VERIFICATION_CODE_EXPIRY_MINUTES * 60 * 1000
            );

            await user.save();

            try {
                await sendVerificationEmail({
                    to: user.email,
                    firstName: user.firstName,
                    verificationCode
                });
            } catch (emailError) {
                console.error(
                    "Resend verification email failed:",
                    emailError.message
                );

                return res.status(503).json({
                    message: "The verification email could not be sent. Please try again later."
                });
            }

            return res.json({
                message: genericMessage
            });

        } catch (error) {
            console.error(
                "Resend verification error:",
                error.message
            );

            return res.status(500).json({
                message: "An unexpected error occurred while requesting a new verification code."
            });
        }
    }
);

// --------------------------------------------------
// FORGOT PASSWORD
// --------------------------------------------------

router.post(
    "/forgot-password",
    forgotPasswordLimiter,
    async (req, res) => {
        const genericMessage =
            "If an active account exists for this email address, a password reset link will be sent.";

        try {
            const email = typeof req.body.email === "string"
                ? req.body.email.trim().toLowerCase()
                : "";

            if (
                !email ||
                email.length > 254 ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
            ) {
                return res.status(400).json({
                    message: "Please enter a valid email address."
                });
            }

            const user = await User.findOne({
                email,
                isActive: true
            });

            // Never reveal whether an account exists.
            if (!user) {
                return res.json({
                    message: genericMessage
                });
            }

            // Generate a cryptographically secure reset token.
            const resetToken = crypto.randomBytes(32).toString("hex");

            // Store only the SHA-256 hash.
            user.passwordResetTokenHash = crypto
                .createHash("sha256")
                .update(resetToken)
                .digest("hex");

            user.passwordResetExpiresAt = new Date(
                Date.now() +
                PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000
            );

            await user.save();

            const frontendUrl = (
                process.env.FRONTEND_URL || "http://localhost:5173"
            ).replace(/\/+$/, "");

            const resetUrl =
                `${frontendUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;

            try {
    const emailResult = await sendPasswordResetEmail({
        to: user.email,
        firstName: user.firstName,
        resetUrl
    });

    console.log(
        "[Password reset] SMTP accepted message:",
        emailResult.messageId || "Message accepted"
    );
} catch (emailError) {
                console.error(
                    "Password reset email failed:",
                    emailError.message
                );
            }

            return res.json({
                message: genericMessage
            });

        } catch (error) {
            console.error(
                "Forgot password error:",
                error.message
            );

            return res.status(500).json({
                message: "An unexpected error occurred while requesting a password reset."
            });
        }
    }
);


// --------------------------------------------------
// RESET PASSWORD
// --------------------------------------------------

router.post(
    "/reset-password",
    resetPasswordLimiter,
    async (req, res) => {
        try {
            const resetToken = typeof req.body.token === "string"
                ? req.body.token.trim()
                : "";

            const newPassword = typeof req.body.password === "string"
                ? req.body.password
                : "";

            if (!resetToken || !newPassword) {
                return res.status(400).json({
                    message: "Reset token and new password are required."
                });
            }

            if (!/^[a-f0-9]{64}$/i.test(resetToken)) {
                return res.status(400).json({
                    message: "The password reset link is invalid or expired."
                });
            }

            if (newPassword.length < 8) {
                return res.status(400).json({
                    message: "Password must contain at least 8 characters."
                });
            }

            if (Buffer.byteLength(newPassword, "utf8") > 72) {
                return res.status(400).json({
                    message: "Password is too long."
                });
            }

            const resetTokenHash = crypto
                .createHash("sha256")
                .update(resetToken)
                .digest("hex");

            const user = await User.findOne({
                passwordResetTokenHash: resetTokenHash,
                passwordResetExpiresAt: {
                    $gt: new Date()
                },
                isActive: true
            }).select("+passwordResetTokenHash +passwordResetExpiresAt +sessions");

            if (!user) {
                return res.status(400).json({
                    message: "The password reset link is invalid or expired."
                });
            }

            // Update the password.
            // The existing User model's password middleware
            // will hash it before saving.
            user.password = newPassword;

            // Invalidate the reset token.
            user.passwordResetTokenHash = undefined;
            user.passwordResetExpiresAt = undefined;

            // Revoke all existing sessions.
            user.sessions = [];

 await user.save();

            // Send a security notification after a successful password reset.
            // Email failure must not undo the password reset.
            try {
                await sendSecurityNotificationEmail({
                    to: user.email,
                    firstName: user.firstName,
                    subject: "Your BitChest password was reset",
                    message:
                        "Your BitChest password was successfully reset. All existing sessions have been signed out. If you did not perform this action, please contact the BitChest administrator immediately."
                });
            } catch (emailError) {
                console.error(
                    "Password-reset notification email failed:",
                    emailError.message
                );
            }

            return res.status(200).json({
                message: "Your password has been reset successfully. Please sign in again."
            });

        } catch (error) {
            console.error(
                "Reset password error:",
                error.message
            );

            return res.status(500).json({
                message: "An unexpected error occurred while resetting your password."
            });
        }
    }
);

// --------------------------------------------------
// LOGIN
// --------------------------------------------------

router.post("/login", loginLimiter, async (req, res) => {
    try {
        const email = typeof req.body.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";

        const password = typeof req.body.password === "string"
            ? req.body.password
            : "";

        const rememberMe = req.body.rememberMe === true;

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required."
            });
        }

        if (
            typeof process.env.JWT_SECRET !== "string" ||
            process.env.JWT_SECRET.length < 64
        ) {
            console.error("JWT_SECRET is missing or too short.");

            return res.status(500).json({
                message: "Authentication is not configured correctly."
            });
        }

        const user = await User.findOne({
            email,
            isActive: true
        }).select("+password +sessions");

        if (!user || !(await user.comparePassword(password))) {
            return res.status(401).json({
                message: "Invalid email or password."
            });
        }

        if (!user.emailVerified) {
            return res.status(403).json({
                message: "Please verify your email address before signing in."
            });
        }

        // Create a revocable server-side session.
        const session = await createSession(user, rememberMe, res);

        return res.status(200).json({
            message: user.mustChangePassword
                ? "Login successful. You must change your password."
                : "Login successful.",
            token: session.token,
            user: {
                id: user._id.toString(),
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                roles: user.roles,
                mustChangePassword: user.mustChangePassword
            }
        });

    } catch (error) {
        console.error("Login error:", error.message);

        return res.status(500).json({
            message: "An unexpected error occurred during login."
        });
    }
});

// --------------------------------------------------
// REFRESH ACCESS TOKEN
// --------------------------------------------------

router.post("/refresh", async (req, res) => {
    try {
        const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

        if (!refreshToken || typeof refreshToken !== "string") {
            clearRefreshCookie(res);

            return res.status(401).json({
                message: "Your session has expired. Please sign in again.",
            });
        }

        const refreshTokenHash = hashRefreshToken(refreshToken);

        const user = await User.findOne({
            isActive: true,
            sessions: {
                $elemMatch: {
                    refreshTokenHash,
                    expiresAt: { $gt: new Date() },
                },
            },
        }).select("+sessions");

        if (!user) {
            clearRefreshCookie(res);

            return res.status(401).json({
                message: "Your session is invalid or expired. Please sign in again.",
            });
        }

        const currentSession = user.sessions.find(
            (session) =>
                session.refreshTokenHash === refreshTokenHash &&
                session.expiresAt > new Date()
        );

        if (!currentSession) {
            clearRefreshCookie(res);

            return res.status(401).json({
                message: "Your session is invalid or expired. Please sign in again.",
            });
        }

        // Rotate the refresh token while preserving the original expiry.
        const newRefreshToken = crypto.randomBytes(48).toString("base64url");

        currentSession.refreshTokenHash =
            hashRefreshToken(newRefreshToken);

        await user.save();

        const remainingTime =
            currentSession.expiresAt.getTime() - Date.now();

        setRefreshCookie(
            res,
            newRefreshToken,
            currentSession.rememberMe,
            remainingTime
        );

        const token = createAccessToken(
            user,
            currentSession.sessionId
        );

        return res.status(200).json({
            token,
            user: {
                id: user._id.toString(),
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                roles: user.roles,
                mustChangePassword: user.mustChangePassword,
            },
        });

    } catch (error) {
        console.error("Session refresh error:", error.message);

        return res.status(500).json({
            message: "An unexpected error occurred while refreshing your session.",
        });
    }
});


// --------------------------------------------------
// LOGOUT
// --------------------------------------------------

router.post("/logout", async (req, res) => {
    try {
        const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

        if (refreshToken) {
            const refreshTokenHash = hashRefreshToken(refreshToken);

            const user = await User.findOne({
                sessions: {
                    $elemMatch: {
                        refreshTokenHash,
                    },
                },
            }).select("+sessions");

            if (user) {
                user.sessions = user.sessions.filter(
                    (session) =>
                        session.refreshTokenHash !== refreshTokenHash
                );

                await user.save();
            }
        }

        clearRefreshCookie(res);

        return res.status(200).json({
            message: "You have been signed out successfully.",
        });

    } catch (error) {
        console.error("Logout error:", error.message);

        clearRefreshCookie(res);

        return res.status(500).json({
            message: "An unexpected error occurred during logout.",
        });
    }
});

module.exports = router;