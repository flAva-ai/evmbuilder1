import { MongoClient, type Db } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  console.warn("MONGODB_URI is not configured");
}

let client: MongoClient | null = null;
let clientPromise: Promise<MongoClient> | null = null;

export async function getDb(): Promise<Db> {
  const connectionString = process.env.MONGODB_URI;

  if (!connectionString) {
    throw new Error("MONGODB_URI environment variable is missing");
  }

  if (!clientPromise) {
    client = new MongoClient(connectionString);
    clientPromise = client.connect();
  }

  const connectedClient = await clientPromise;

  return connectedClient.db(process.env.MONGODB_DATABASE || "flava");
}