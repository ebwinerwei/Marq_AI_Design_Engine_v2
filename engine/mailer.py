"""SMTP transport for login codes; credentials stay outside the project database."""
import getpass
import html
import json
import os
import re
import smtplib
import ssl
import tempfile
from contextlib import contextmanager
from email.message import EmailMessage
from pathlib import Path


class ConfigurationError(ValueError):
    pass


ENV = {'host': 'MADE_SMTP_HOST', 'port': 'MADE_SMTP_PORT',
       'from': 'MADE_SMTP_FROM', 'user': 'MADE_SMTP_USER',
       'password': 'MADE_SMTP_PASSWORD', 'tlsVersion': 'MADE_SMTP_TLS_VERSION'}


def read_file(path):
    if path is None or not Path(path).exists():
        return {}
    try:
        data = json.loads(Path(path).read_text())
        if not isinstance(data, dict):
            raise ValueError()
        return data
    except (ValueError, OSError):
        raise ConfigurationError('メール設定ファイルを読み込めません。--configure-email で再設定してください') from None


def validate(cfg):
    cfg = dict(cfg)
    for key in ('host', 'from', 'user', 'password', 'tlsVersion'):
        value = cfg.get(key, '')
        if not isinstance(value, str) or '\r' in value or '\n' in value:
            raise ConfigurationError('メール設定の形式が不正です')
        cfg[key] = value if key == 'password' else value.strip()
    if not cfg['host'] or re.search(r'[\s/:]', cfg['host']):
        raise ConfigurationError('SMTPホストを設定してください（URLではなくホスト名）')
    if not re.fullmatch(r'[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+', cfg['from']):
        raise ConfigurationError('送信元メールアドレスを設定してください')
    try:
        cfg['port'] = int(cfg.get('port', 465))
        if not 1 <= cfg['port'] <= 65535:
            raise ValueError()
    except (ValueError, TypeError):
        raise ConfigurationError('SMTPポートは1～65535で設定してください') from None
    if bool(cfg['user']) != bool(cfg['password']):
        raise ConfigurationError('SMTPユーザー名とパスワードを両方設定してください')
    if any(token in cfg['user'] for token in ('省略', '…', '...')):
        raise ConfigurationError('省略されていないSMTPユーザー名を入力してください')
    if cfg['tlsVersion'] not in ('', 'auto', 'TLSv1.2'):
        raise ConfigurationError('TLS設定はautoまたはTLSv1.2を指定してください')
    return cfg


def settings(path=None):
    cfg = read_file(path)
    # Existing environment-based deployments retain precedence, including explicit empty values.
    cfg.update({key: os.environ[name] for key, name in ENV.items() if name in os.environ})
    return validate(cfg)


@contextmanager
def connection(cfg):
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    if cfg['tlsVersion'] == 'TLSv1.2':
        ctx.maximum_version = ssl.TLSVersion.TLSv1_2
    if cfg['port'] == 465:
        client = smtplib.SMTP_SSL(cfg['host'], cfg['port'], timeout=15, context=ctx)
    else:
        client = smtplib.SMTP(cfg['host'], cfg['port'], timeout=15)
    with client as smtp:
        if cfg['port'] != 465:
            # No plaintext fallback; authentication is attempted only after successful TLS.
            smtp.starttls(context=ctx)
        if cfg['user']:
            # smtplib performs SMTP AUTH encoding. Supply the original credentials, not base64.
            smtp.login(cfg['user'], cfg['password'])
        yield smtp


def message(sender, address, code):
    if not re.fullmatch(r'[0-9]{6}', str(code)):
        raise ConfigurationError('認証コードの形式が不正です')
    msg = EmailMessage()
    msg['Subject'] = 'Marq M.A.D.E. ログイン認証コード'
    msg['From'] = sender
    msg['To'] = address
    msg.set_content(f'Marq M.A.D.E. ログイン認証コード: {code}\n'
                    '有効期限は発行から10分間です。ログイン画面に入力してください。\n'
                    'このコードを他人に共有しないでください。心当たりがない場合は、このメールを破棄してください。')
    msg.add_alternative(f'''<!doctype html><html lang="ja"><head><meta charset="UTF-8"></head>
<body style="margin:0;background:#f1f4f7;font-family:Arial,sans-serif;color:#172b40">
<table role="presentation" width="100%" cellpadding="24"><tr><td align="center">
<table role="presentation" style="width:100%;max-width:560px;background:white" cellpadding="24">
<tr><td><h2 style="color:#0744f7">Marq M.A.D.E.</h2><p>ログイン認証コード</p>
<p style="font-size:36px;font-weight:bold;letter-spacing:8px">{html.escape(str(code))}</p>
<p>ログイン画面に上記の6桁のコードを入力してください。</p>
<p><strong>有効期限は発行から10分間です。</strong></p>
<p>このコードを他人に共有しないでください。<br>心当たりがない場合は、このメールを破棄してください。</p>
</td></tr></table></td></tr></table></body></html>''', subtype='html')
    return msg


def send_code(address, code, config_path=None):
    cfg = settings(config_path)
    msg = message(cfg['from'], address, code)
    with connection(cfg) as smtp:
        # Envelope sender and header sender match the configured template sender.
        smtp.send_message(msg, from_addr=cfg['from'], to_addrs=[address])


def configure(path):
    """Local terminal maintenance only. Does not send mail or enable deployment."""
    path = Path(path)
    old = read_file(path)
    print('SMTP設定を保存します。メール送信・公開設定の変更は行いません。')
    def ask(label, default=''):
        return input(f'{label}' + (f' [{default}]' if default else '') + ': ').strip() or default
    cfg = {'host': ask('SMTP host', old.get('host', '')),
           'port': ask('SMTP port', str(old.get('port', 587))),
           'from': ask('From email', old.get('from', '')),
           'user': ask('SMTP username (original, not Base64)', old.get('user', '')),
           'tlsVersion': ask('TLS version (TLSv1.2 / auto)', old.get('tlsVersion', 'TLSv1.2'))}
    cfg['password'] = getpass.getpass('SMTP password (hidden; empty keeps saved password): ') or old.get('password', '')
    cfg = validate(cfg)
    if not cfg['user']:
        raise ConfigurationError('SMTPユーザー名とパスワードを入力してください')
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix='.smtp-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as out:
            json.dump(cfg, out, ensure_ascii=False, indent=2)
            out.write('\n')
        os.replace(temp, path)  # mkstemp creates mode 0600; replace also fixes an old permissive file.
    finally:
        if os.path.exists(temp):
            os.unlink(temp)
    print(f'SMTP設定を保存しました: {path}（所有者のみ読み書き可）')
    if any(name in os.environ for name in ENV.values()):
        print('注意: この環境の MADE_SMTP_* がファイル設定より優先されます。')


def check_connection(path):
    cfg = settings(path)
    with connection(cfg):
        pass
    print('SMTP接続・TLS・認証を確認しました。メールは送信していません。')


def safe_error(exc):
    # Never expose SMTP response text: it can contain addresses or authentication details.
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return 'SMTP認証に失敗しました。完全な元のユーザー名とパスワードを確認してください。'
    if isinstance(exc, smtplib.SMTPNotSupportedError):
        return 'SMTPサーバーが必要なSTARTTLSまたは認証方式に対応していません。'
    if isinstance(exc, ssl.SSLError):
        return 'TLS接続に失敗しました。証明書・接続先・TLS設定を確認してください。'
    if isinstance(exc, ConfigurationError):
        return str(exc)
    return 'SMTP接続に失敗しました。接続先・ポート・ネットワーク・代理側の許可設定を確認してください。'
