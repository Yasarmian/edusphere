import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { env } from './config/env';
import { PrismaModule } from './prisma/prisma.service';
import { AccessModule } from './common/access.service';
import { CryptoModule } from './common/crypto.service';
import { PlatformModule } from './common/platform.services';
import { StorageModule } from './common/storage.service';
import { ExportModule } from './common/export.service';
import { MessagingModule } from './common/messaging.service';
import { AuthGuard } from './common/auth.guard';
import { AllExceptionsFilter, ResponseInterceptor } from './common/http';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { CrudModule } from './modules/crud/crud.module';
import { UsersModule } from './modules/users/users.module';
import { SettingsModule } from './modules/settings/settings.module';
import { WebsiteModule } from './modules/website/website.module';
import { StudentsModule } from './modules/students/students.module';
import { AdmissionsModule } from './modules/admissions/admissions.module';
import { FinanceModule } from './modules/finance/finance.module';
import { HrModule } from './modules/hr/hr.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { TimetableModule } from './modules/timetable/timetable.module';
import { ExamsModule } from './modules/exams/exams.module';
import { OperationsModule } from './modules/operations/operations.module';
import { LmsModule } from './modules/lms/lms.module';
import { EngagementModule } from './modules/engagement/engagement.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SystemModule } from './modules/system/system.module';
import { HealthController } from './modules/system/health.controller';

@Module({
  imports: [
    JwtModule.register({}),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      skipIf: () => env().DISABLE_RATE_LIMIT,
    }),
    PrismaModule,
    CryptoModule,
    AccessModule,
    PlatformModule,
    StorageModule,
    ExportModule,
    MessagingModule,
    CrudModule,
    UsersModule,
    SettingsModule,
    WebsiteModule,
    StudentsModule,
    AdmissionsModule,
    FinanceModule,
    HrModule,
    AttendanceModule,
    TimetableModule,
    ExamsModule,
    OperationsModule,
    LmsModule,
    EngagementModule,
    ReportsModule,
    SystemModule,
  ],
  controllers: [AuthController, HealthController],
  providers: [
    AuthService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
