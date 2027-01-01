import { Controller, Get, Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { SignedIn } from './auth/guards.js';
import { SessionsService } from './auth/sessions.service.js';
import { PrismaService } from './prisma.service.js';
import { RateLimitService } from './security/rate-limit.service.js';
import { DirectoryController } from './directory/directory.controller.js';
import { DirectoryService } from './directory/directory.service.js';
import { ConverterService } from './documents/converter.js';
import { DocumentsController } from './documents/documents.controller.js';
import { FontHelperController, FontHelperOnly, FontsService } from './documents/fonts.service.js';
import { InstitutionsService } from './documents/institutions.service.js';
import { LibraryService } from './documents/library.service.js';
import { SignatoriesService } from './documents/signatories.service.js';
import { SigningService } from './documents/signing.service.js';
import { StampsService } from './documents/stamps.service.js';
import { GazetteController, GazetteFilesController, GazettePublicController } from './gazette/gazette.controller.js';
import { GazetteService } from './gazette/gazette.service.js';
import { GazetteStorage } from './gazette/storage.js';
import { FingerprintLoginController } from './fingerprints/fingerprint-login.controller.js';
import { FingerprintsController } from './fingerprints/fingerprints.controller.js';
import { FingerprintsService } from './fingerprints/fingerprints.service.js';
import { ChallengesService } from './fingerprints/webauthn.js';
import { mjsccConfig } from './mjscc/config.js';
import { MjsccModule } from './mjscc/mjscc.module.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

// for uptime checks
@Controller('health')
class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}

@Module({
  // the MJSCC evaluation, served only once its settings are there (src/mjscc/config.ts)
  imports: mjsccConfig ? [MjsccModule] : [],
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    FingerprintsController,
    FingerprintLoginController,
    DirectoryController,
    // the public Gazette's and the local files' routes before the tab's own /gazette/:id
    GazettePublicController,
    GazetteFilesController,
    GazetteController,
    DocumentsController,
    FontHelperController,
  ],
  providers: [
    PrismaService,
    RateLimitService,
    SessionsService,
    AuthService,
    UsersService,
    ChallengesService,
    FingerprintsService,
    DirectoryService,
    GazetteStorage,
    GazetteService,
    FontsService,
    FontHelperOnly,
    ConverterService,
    InstitutionsService,
    SignatoriesService,
    StampsService,
    LibraryService,
    SigningService,
    SignedIn,
  ],
})
export class AppModule {}
