import type { FastifyBaseLogger } from "fastify";
import nodemailer, { type Transporter } from "nodemailer";
import type { AppEnv } from "../config/env.js";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  token?: string;
}

export interface Mailer {
  sendVerificationEmail(params: {
    to: string;
    name: string;
    verifyUrl: string;
    token: string;
  }): Promise<void>;
  sendPasswordResetEmail(params: {
    to: string;
    name: string;
    resetUrl: string;
    token: string;
  }): Promise<void>;
  sendNotificationEmail(params: {
    to: string;
    name: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(
    private readonly from: string,
    host: string,
    port: number,
    user?: string,
    pass?: string,
  ) {
    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      ...(user && pass ? { auth: { user, pass } } : {}),
    });
  }

  public async sendVerificationEmail(params: {
    to: string;
    name: string;
    verifyUrl: string;
    token: string;
  }): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: params.to,
      subject: "Verify your StudyYatra Boarding Pass",
      text: `Namaste ${params.name},\n\nVerify your StudyYatra email by visiting:\n${params.verifyUrl}\n`,
      html: `<p>Namaste ${params.name},</p><p>Verify your StudyYatra email here: <a href="${params.verifyUrl}">${params.verifyUrl}</a></p>`,
    });
  }

  public async sendPasswordResetEmail(params: {
    to: string;
    name: string;
    resetUrl: string;
    token: string;
  }): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: params.to,
      subject: "Reset your StudyYatra Ticket Password",
      text: `Namaste ${params.name},\n\nReset your password here (valid for 1 hour):\n${params.resetUrl}\n`,
      html: `<p>Namaste ${params.name},</p><p>Reset your password here (valid for 1 hour): <a href="${params.resetUrl}">${params.resetUrl}</a></p>`,
    });
  }

  public async sendNotificationEmail(params: {
    to: string;
    name: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
  }
}

export class LoggingMailer implements Mailer {
  constructor(private readonly logger?: FastifyBaseLogger) {}

  public async sendVerificationEmail(params: {
    to: string;
    name: string;
    verifyUrl: string;
    token: string;
  }): Promise<void> {
    this.logger?.info(
      { email: params.to, verifyUrl: params.verifyUrl },
      "Verification email dispatched to dev log outbox",
    );
  }

  public async sendPasswordResetEmail(params: {
    to: string;
    name: string;
    resetUrl: string;
    token: string;
  }): Promise<void> {
    this.logger?.info(
      { email: params.to, resetUrl: params.resetUrl },
      "Password reset email dispatched to dev log outbox",
    );
  }

  public async sendNotificationEmail(params: {
    to: string;
    name: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<void> {
    this.logger?.info(
      { email: params.to, subject: params.subject },
      "Notification email dispatched to dev log outbox",
    );
  }
}

export function createMailer(env: AppEnv, logger?: FastifyBaseLogger): Mailer {
  if (env.SMTP_HOST && env.SMTP_HOST.trim().length > 0) {
    return new SmtpMailer(
      env.SMTP_FROM,
      env.SMTP_HOST,
      env.SMTP_PORT,
      env.SMTP_USER,
      env.SMTP_PASS,
    );
  }
  return new LoggingMailer(logger);
}
