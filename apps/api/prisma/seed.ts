import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { PrismaClient } from "@prisma/client";

loadDotenv({ path: path.resolve(process.cwd(), "../../.env") });
loadDotenv({ path: path.resolve(process.cwd(), ".env") });

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const settings = [
    {
      key: "platform_name",
      value: "StudyYatra",
      description: "Display name for the MSOT gamified learning platform",
    },
    {
      key: "design_theme",
      value: "railway-light",
      description: "Default StudyYatra visual theme",
    },
    {
      key: "xp_engine_version",
      value: "1.0.0",
      description: "Server-side XP engine contract version",
    },
  ];

  for (const setting of settings) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      update: {
        value: setting.value,
        description: setting.description,
      },
      create: setting,
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error("Failed to seed database:", error);
    await prisma.$disconnect();
    process.exit(1);
  });
