#!/usr/bin/env python3
"""Create signed Aaja Kati update.json.

Basic update = OTA web bundle (index.html, styles.css, app.js).
Feature update = APK file download + Android installer.
Private signing key stays outside the repo:
  ~/.aaja-kati-signing/update-private.pem
"""
import argparse, base64, hashlib, json, pathlib, subprocess, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent

def sha256(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--basic-version', required=True)
    ap.add_argument('--basic-code', required=True, type=int)
    ap.add_argument('--basic-notes', default='Basic OTA update')
    ap.add_argument('--min-native-code', type=int, default=5)
    ap.add_argument('--feature-version', required=True)
    ap.add_argument('--feature-code', required=True, type=int)
    ap.add_argument('--feature-notes', default='Feature update')
    ap.add_argument('--apk', required=True)
    ap.add_argument('--apk-url', required=True)
    ap.add_argument('--base-url', default='https://aaja-kati.pages.dev')
    ap.add_argument('--key', default=str(pathlib.Path.home() / '.aaja-kati-signing/update-private.pem'))
    ap.add_argument('--out', default=str(ROOT / 'update.json'))
    args = ap.parse_args()

    files = []
    for name in ['index.html', 'styles.css', 'app.js']:
        files.append({'path': name, 'url': f"{args.base_url}/{name}",
                      'sha256': sha256(ROOT / name)})
    manifest = {
        'schema': 1,
        'basic': {'version': args.basic_version, 'code': args.basic_code,
                  'minNativeCode': args.min_native_code, 'notes': args.basic_notes,
                  'files': files},
        'feature': {'version': args.feature_version, 'code': args.feature_code,
                    'notes': args.feature_notes, 'apkUrl': args.apk_url,
                    'sha256': sha256(args.apk)},
    }
    canonical = '|'.join([
        str(manifest['schema']), str(args.basic_code), args.basic_version,
        str(args.min_native_code),
        ''.join(f"{f['path']}:{f['sha256']};" for f in files),
        str(args.feature_code), args.feature_version, args.apk_url,
        manifest['feature']['sha256'],
    ])
    with tempfile.NamedTemporaryFile() as tmp:
        tmp.write(canonical.encode()); tmp.flush()
        sig = subprocess.check_output(
            ['openssl', 'dgst', '-sha256', '-sign', args.key, tmp.name])
    manifest['signature'] = base64.b64encode(sig).decode()
    pathlib.Path(args.out).write_text(json.dumps(manifest, indent=2) + '\n')
    print(f"Wrote {args.out}: basic {args.basic_version} ({args.basic_code}), "
          f"feature {args.feature_version} ({args.feature_code})")

if __name__ == '__main__':
    main()
