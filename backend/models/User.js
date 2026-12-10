const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const sessionSchema = new mongoose.Schema(
    {
        sessionId: {
            type: String,
            required: true
        },

        refreshTokenHash: {
            type: String,
            required: true
        },

        expiresAt: {
            type: Date,
            required: true
        },

        rememberMe: {
            type: Boolean,
            default: false
        },

        createdAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        _id: false
    }
);

const userSchema = new mongoose.Schema(
    {
        firstName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100
        },

        lastName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: 254
        },

        password: {
            type: String,
            required: true,
            select: false,
            minlength: 8
        },

        roles: {
            type: [{
                type: String,
                enum: ["ROLE_ADMIN", "ROLE_CLIENT"]
            }],
            default: ["ROLE_CLIENT"],
            validate: {
                validator: function (roles) {
                    return roles.length > 0;
                },
                message: "A user must have at least one role."
            }
        },

        euroBalance: {
            type: mongoose.Schema.Types.Decimal128,
            default: () => mongoose.Types.Decimal128.fromString("500.00")
        },

        mustChangePassword: {
            type: Boolean,
            default: false
        },

        isActive: {
            type: Boolean,
            default: true
        },

        // Existing accounts remain verified by default.
        // New accounts will explicitly set this to false.
        emailVerified: {
            type: Boolean,
            default: true
        },

        // Email verification
        emailVerificationCodeHash: {
            type: String,
            select: false
        },

        emailVerificationExpiresAt: {
            type: Date,
            select: false
        },

        // Password recovery
        passwordResetTokenHash: {
            type: String,
            select: false
        },

        passwordResetExpiresAt: {
            type: Date,
            select: false
        },

        // Secure, revocable login sessions
        sessions: {
            type: [sessionSchema],
            default: [],
            select: false
        }
    },
    {
        timestamps: true
    }
);

userSchema.pre("save", async function () {
    if (!this.isModified("password")) {
        return;
    }

    this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model("User", userSchema);