import { closeDatabaseConnection, getDatabaseConnection } from './database.js';

async function test() {
    try {
        console.log("Initializing database connection...");
        const db = await getDatabaseConnection();

        console.log("Fetching categories from database...");
        const categories = await db.all('SELECT * FROM categories');
        console.log("Categories found:", categories);

        console.log("Database initialized successfully!");
    } catch (error) {
        console.error("An error occurred during initialization:", error);
        process.exitCode = 1;
    } finally {
        await closeDatabaseConnection();
    }
}

test();