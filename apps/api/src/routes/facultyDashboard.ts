import { FacultyNudgeRequestSchema } from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../lib/errors.js";
import { requireRole } from "../plugins/authGuard.js";
import type { DashboardAggregationService } from "../services/dashboardAggregationService.js";

const FacultySectionQuerySchema = z.object({
  sectionId: z.string().min(1).optional(),
  refresh: z.enum(["true", "false"]).optional(),
});

export async function registerFacultyDashboardRoutes(
  app: FastifyInstance,
  params: {
    dashboardAggregation: DashboardAggregationService;
  },
): Promise<void> {
  const { dashboardAggregation } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    "/faculty/dashboard",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { querystring: FacultySectionQuerySchema },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      return dashboardAggregation.getFacultyDashboard({
        actor: request.authUser,
        ...(request.query.sectionId ? { sectionId: request.query.sectionId } : {}),
        bypassCache: request.query.refresh === "true",
      });
    },
  );

  typedApp.post(
    "/faculty/students/:studentId/nudge",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        params: z.object({ studentId: z.string().min(1) }),
        body: FacultyNudgeRequestSchema.optional(),
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      return dashboardAggregation.sendGentleNudge({
        actor: request.authUser,
        studentId: request.params.studentId,
        ...(request.body?.customMessage !== undefined
          ? { customMessage: request.body.customMessage }
          : {}),
      });
    },
  );

  typedApp.get(
    "/faculty/dashboard/export",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        querystring: z.object({
          sectionId: z.string().min(1).optional(),
        }),
      },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const exported = await dashboardAggregation.exportFacultyCsv({
        actor: request.authUser,
        ...(request.query.sectionId ? { sectionId: request.query.sectionId } : {}),
      });

      return reply
        .header("Content-Type", exported.contentType)
        .header("Content-Disposition", `attachment; filename="${exported.filename}"`)
        .send(exported.body);
    },
  );
}
