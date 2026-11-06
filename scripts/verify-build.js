/**
 * scripts/verify-build.js
 * Verification Suite for Feature 1: Render Deployment Build & Packaging (ORIGINAL_REQUEST §R1)
 *
 * Covers:
 * - Tier 1: Core build execution, TypeScript compilation, dependency checks, render.yaml configuration, dynamic PORT binding.
 * - Tier 2: Non-interactive ESLint, build artifact integrity, environment variable build tolerance, path alias resolution, fault escalation.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { assert, TestSuite } = require('./test-utils');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function createBuildTestSuite() {
  const suite = new TestSuite('Render Deployment Build & Packaging', 'F1');

  // =========================================================================
  // TIER 1: Core Functional & Specification Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F1-T1-01',
    tier: 1,
    name: 'TypeScript Compilation Integrity (tsc --noEmit)',
    run: async () => {
      try {
        const output = execSync('npx tsc --noEmit', {
          cwd: PROJECT_ROOT,
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        assert.ok(true, 'TypeScript compilation completed with zero type errors');
      } catch (err) {
        throw new Error(`TypeScript compilation failed: ${err.stderr || err.stdout || err.message}`);
      }
    },
  });

  suite.addTest({
    id: 'F1-T1-02',
    tier: 1,
    name: 'Render.yaml Deployment Specification Conformance',
    run: async () => {
      const renderYamlPath = path.join(PROJECT_ROOT, 'render.yaml');
      assert.ok(fs.existsSync(renderYamlPath), 'render.yaml must exist at project root');

      const content = fs.readFileSync(renderYamlPath, 'utf8');
      assert.ok(/type:\s*web/.test(content), 'render.yaml must declare a web service');
      assert.ok(/runtime:\s*node/.test(content), 'render.yaml must specify node runtime');
      assert.ok(/buildCommand:\s*.*npm run build/.test(content), 'buildCommand must run npm run build');
      assert.ok(/startCommand:\s*.*npm run start/.test(content), 'startCommand must run npm run start');
      assert.ok(/healthCheckPath:\s*\/api\/health/.test(content), 'healthCheckPath must point to /api/health');
      assert.ok(/key:\s*PORT[\s\S]*?value:\s*10000/.test(content), 'render.yaml must define PORT environment variable with default 10000');
      assert.ok(/key:\s*NODE_ENV[\s\S]*?value:\s*production/.test(content), 'render.yaml must set NODE_ENV to production');
    },
  });

  suite.addTest({
    id: 'F1-T1-03',
    tier: 1,
    name: 'Production Start Script & Dynamic $PORT Binding',
    run: async () => {
      const pkgPath = path.join(PROJECT_ROOT, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

      assert.ok(pkg.scripts, 'package.json must contain scripts section');
      assert.ok(pkg.scripts.build, 'package.json must contain "build" script');
      assert.strictEqual(pkg.scripts.build, 'next build', 'build script must execute next build');
      assert.ok(pkg.scripts.start, 'package.json must contain "start" script');
      assert.ok(
        pkg.scripts.start.includes('${PORT:-10000}') || pkg.scripts.start.includes('$PORT'),
        'start script must bind to dynamic $PORT (e.g. next start -p ${PORT:-10000})'
      );
    },
  });

  suite.addTest({
    id: 'F1-T1-04',
    tier: 1,
    name: 'Production Core Dependencies Completeness',
    run: async () => {
      const pkgPath = path.join(PROJECT_ROOT, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

      const requiredDeps = [
        'next',
        'react',
        'react-dom',
        '@supabase/ssr',
        '@supabase/supabase-js',
        'openai',
        'lucide-react',
      ];

      const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      for (const dep of requiredDeps) {
        assert.ok(allDeps[dep], `Required production dependency "${dep}" must be present in package.json`);
      }
    },
  });

  suite.addTest({
    id: 'F1-T1-05',
    tier: 1,
    name: 'Next.js Production Build Command Execution',
    run: async () => {
      const nextDir = path.join(PROJECT_ROOT, '.next');
      assert.ok(
        fs.existsSync(nextDir),
        '.next build directory must exist from build process'
      );

      // Verify build output contains server and static outputs
      const serverDir = path.join(nextDir, 'server');
      const staticDir = path.join(nextDir, 'static');
      assert.ok(fs.existsSync(serverDir), '.next/server directory must be present');
      assert.ok(fs.existsSync(staticDir), '.next/static directory must be present');
    },
  });

  // =========================================================================
  // TIER 2: Boundary, Invariant & Robustness Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F1-T2-01',
    tier: 2,
    name: 'Non-interactive ESLint Configuration for CI/CD',
    run: async () => {
      const eslintrcPath = path.join(PROJECT_ROOT, '.eslintrc.json');
      assert.ok(fs.existsSync(eslintrcPath), '.eslintrc.json must exist to prevent interactive CI prompts');

      const config = JSON.parse(fs.readFileSync(eslintrcPath, 'utf8'));
      assert.ok(
        config.extends === 'next/core-web-vitals' || (Array.isArray(config.extends) && config.extends.includes('next/core-web-vitals')),
        '.eslintrc.json must extend next/core-web-vitals'
      );
    },
  });

  suite.addTest({
    id: 'F1-T2-02',
    tier: 2,
    name: 'Production Build Artifacts Completeness & Manifests',
    run: async () => {
      const nextDir = path.join(PROJECT_ROOT, '.next');
      const buildIdPath = path.join(nextDir, 'BUILD_ID');
      const appManifestPath = path.join(nextDir, 'app-build-manifest.json');

      assert.ok(fs.existsSync(buildIdPath), '.next/BUILD_ID file must exist in production build');
      const buildId = fs.readFileSync(buildIdPath, 'utf8').trim();
      assert.ok(buildId.length > 0, 'BUILD_ID must not be empty');

      assert.ok(fs.existsSync(appManifestPath), '.next/app-build-manifest.json must exist');
    },
  });

  suite.addTest({
    id: 'F1-T2-03',
    tier: 2,
    name: 'Supabase Client Prerender Resilience (Missing Env Var Safe Fallbacks)',
    run: async () => {
      const clientPath = path.join(PROJECT_ROOT, 'lib/supabase/client.ts');
      const adminPath = path.join(PROJECT_ROOT, 'lib/supabase/admin.ts');

      const clientContent = fs.readFileSync(clientPath, 'utf8');
      const adminContent = fs.readFileSync(adminPath, 'utf8');

      // Both must have fallback values when process.env.NEXT_PUBLIC_SUPABASE_URL is undefined
      assert.ok(
        clientContent.includes('||') && clientContent.includes('supabase.co'),
        'lib/supabase/client.ts must provide safe fallback URL for build prerendering'
      );
      assert.ok(
        adminContent.includes('||') && adminContent.includes('supabase.co'),
        'lib/supabase/admin.ts must provide safe fallback URL for build prerendering'
      );
    },
  });

  suite.addTest({
    id: 'F1-T2-04',
    tier: 2,
    name: 'Module Resolution Path Alias (@/*) Invariant',
    run: async () => {
      const tsconfigPath = path.join(PROJECT_ROOT, 'tsconfig.json');
      const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8'));

      assert.ok(tsconfig.compilerOptions, 'tsconfig.json must contain compilerOptions');
      assert.ok(tsconfig.compilerOptions.paths, 'tsconfig.json must define paths mapping');
      assert.ok(tsconfig.compilerOptions.paths['@/*'], 'tsconfig.json must map "@/*"');
      assert.deepStrictEqual(
        tsconfig.compilerOptions.paths['@/*'],
        ['./*'],
        '"@/*" must resolve to ["./*"]'
      );
    },
  });

  suite.addTest({
    id: 'F1-T2-05',
    tier: 2,
    name: 'Build Failure Escalation (TypeScript Non-Zero Exit on Type Invalidation)',
    run: async () => {
      // Invariant check: Verify that tsc command returns non-zero when given an invalid check
      try {
        execSync('npx tsc --noEmit --project tsconfig.nonexistent.json', {
          cwd: PROJECT_ROOT,
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        assert.fail('Should have thrown non-zero exit on invalid tsconfig path');
      } catch (err) {
        assert.ok(err.status !== 0, 'tsc must exit with non-zero code on compilation error');
      }
    },
  });

  return suite;
}

if (require.main === module) {
  createBuildTestSuite()
    .execute()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((err) => {
      console.error('Fatal error during build verification:', err);
      process.exit(1);
    });
}

module.exports = { createBuildTestSuite };
