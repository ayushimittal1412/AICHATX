import mongoose from "mongoose";


async function connect() {
    if (!process.env.MONGODB_URI) {
        console.error("MONGODB_URI is not configured");
        return;
    }
    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("Connected to MongoDB");
    } catch (err) {
        console.error("MongoDB connection failed:", err.message);
    }
}

export default connect;