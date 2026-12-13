import userModel from '../models/user.model.js';



export const createUser = async ({
    email, password
}) => {

    if (!email || !password) {
        throw new Error('Email and password are required');
    }

    if (password.length < 8) {
        throw new Error('Password must be at least 8 characters long');
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await userModel.findOne({ email: normalizedEmail });
    if (existing) {
        const conflict = new Error('Email is already registered');
        conflict.status = 409;
        throw conflict;
    }

    const hashedPassword = await userModel.hashPassword(password);

    const user = await userModel.create({
        email: normalizedEmail,
        password: hashedPassword
    });

    return user;

}

export const getAllUsers = async ({ userId }) => {
    const users = await userModel.find({
        _id: { $ne: userId }
    });
    return users;
}