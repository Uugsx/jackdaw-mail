/** Какие файлы умеет показывать встроенный просмотр. Без DOM и тяжёлых модулей. */

export type PreviewKind = "pdf" | "image" | "document" | "text" | "audio" | "video";

/** Chromium показывает сам */
const kImageExt = ["png", "gif", "jpg", "jpeg", "jpe", "jfif", "webp", "bmp", "avif", "ico", "svg"];
/** Chromium не показывает: картинку готовит система (@see `systemImage`) */
const kSystemImageExt = ["heic", "heif", "tif", "tiff"];
const kDocumentExt = [
  "docx", "docm", "dotx", "doc", "dot", "odt", "ott", "rtf",
  "xlsx", "xlsm", "xltx", "xls", "xlt", "ods", "ots", "csv", "tsv",
  "pptx", "pptm", "ppsx", "potx", "odp",
  "md", "markdown", "html", "htm", "xhtml",
  "eml", "msg", "ics", "ical", "ifb", "vcf", "vcard", "zip",
];
const kAudioExt = ["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "weba"];
const kVideoExt = ["mp4", "m4v", "webm", "ogv", "mov"];

/** Текст: расширение (или имя без расширения) → язык подсветки lowlight; "": без подсветки */
const kTextLanguages: Record<string, string> = {
  // Данные
  "xml": "xml", "xsd": "xml", "xsl": "xml", "xslt": "xml", "wsdl": "xml", "rss": "xml", "atom": "xml", "kml": "xml",
  "gpx": "xml", "fb2": "xml", "plist": "xml", "xaml": "xml", "csproj": "xml", "resx": "xml", "dtd": "xml",
  "json": "json", "geojson": "json", "webmanifest": "json", "ipynb": "json", "har": "json", "jsonl": "json", "ndjson": "json",
  "yaml": "yaml", "yml": "yaml", "toml": "ini", "ini": "ini", "cfg": "ini", "conf": "ini", "inf": "ini", "reg": "ini",
  "properties": "ini", "editorconfig": "ini", "url": "ini", "desktop": "ini", "env": "ini",
  "sql": "sql", "graphql": "graphql", "gql": "graphql", "diff": "diff", "patch": "diff",
  // Простой текст
  "txt": "", "log": "", "text": "", "nfo": "", "srt": "", "vtt": "", "asc": "", "pem": "", "tex": "", "bib": "", "rst": "",
  "adoc": "", "org": "", "readme": "", "license": "", "changelog": "", "authors": "", "gitignore": "", "gitattributes": "",
  "dockerignore": "", "lst": "", "po": "", "bsl": "",
  // Исходный код. Показать безопаснее, чем открыть: .bat, .js и .ps1 система запустила бы
  "js": "javascript", "mjs": "javascript", "cjs": "javascript", "jsx": "javascript", "ts": "typescript", "tsx": "typescript",
  "svelte": "xml", "vue": "xml", "css": "css", "scss": "scss", "less": "less", "py": "python", "rb": "ruby", "php": "php",
  "java": "java", "kt": "kotlin", "kts": "kotlin", "c": "c", "h": "c", "cpp": "cpp", "cc": "cpp", "cxx": "cpp", "hpp": "cpp",
  "cs": "csharp", "go": "go", "rs": "rust", "swift": "swift", "m": "objectivec", "mm": "objectivec", "lua": "lua",
  "pl": "perl", "pm": "perl", "r": "r", "vb": "vbnet", "vbs": "vbnet", "bas": "vbnet", "sh": "bash", "bash": "bash", "zsh": "bash",
  "bat": "", "cmd": "", "ps1": "", "psm1": "", "dockerfile": "bash", "makefile": "makefile", "mk": "makefile", "cmake": "",
  "gradle": "", "groovy": "", "scala": "", "dart": "", "asm": "", "pas": "", "ino": "arduino", "tf": "",
};

/** Для файлов без знакомого расширения, например картинки из буфера обмена в чате */
const kMIMEFormats: Record<string, string> = {
  "image/png": "png", "image/gif": "gif", "image/jpeg": "jpg", "image/webp": "webp", "image/bmp": "bmp",
  "image/avif": "avif", "image/svg+xml": "svg", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico",
  "image/heic": "heic", "image/heif": "heif", "image/tiff": "tiff",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/msword": "doc", "application/vnd.ms-excel": "xls",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.oasis.opendocument.presentation": "odp",
  "application/rtf": "rtf", "text/rtf": "rtf", "text/csv": "csv", "text/tab-separated-values": "tsv",
  "text/markdown": "md", "text/html": "html", "application/xhtml+xml": "xhtml",
  "message/rfc822": "eml", "application/vnd.ms-outlook": "msg",
  "text/calendar": "ics", "application/ics": "ics", "text/vcard": "vcf", "text/x-vcard": "vcf",
  "application/zip": "zip", "application/x-zip-compressed": "zip",
  "text/xml": "xml", "application/xml": "xml", "application/json": "json", "text/json": "json",
  "application/yaml": "yaml", "application/x-yaml": "yaml", "text/yaml": "yaml", "application/sql": "sql",
  "application/javascript": "js", "text/javascript": "js", "text/plain": "txt",
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/wav": "wav",
  "audio/x-wav": "wav", "audio/ogg": "ogg", "audio/opus": "opus", "audio/flac": "flac", "audio/webm": "weba",
  "video/mp4": "mp4", "video/webm": "webm", "video/ogg": "ogv", "video/quicktime": "mov",
};

/** Файлы, которые узнаются по имени целиком */
const kWholeNames = ["readme", "license", "changelog", "authors", "dockerfile", "makefile"];

function extension(filename: string | null | undefined): string {
  let parts = (filename ?? "").toLowerCase().split(".");
  return parts.length > 1 || kWholeNames.includes(parts[0]) ? parts.pop() : "";
}

function kindOfFormat(format: string): PreviewKind | null {
  return format == "pdf" ? "pdf"
    : kImageExt.includes(format) || kSystemImageExt.includes(format) ? "image"
    : kDocumentExt.includes(format) ? "document"
    : Object.hasOwn(kTextLanguages, format) ? "text"
    : kAudioExt.includes(format) ? "audio"
    : kVideoExt.includes(format) ? "video"
    : null;
}

/** Формат в виде расширения («xml», «docx») или null, если просмотр такого не умеет.
 * Расширение важнее типа: почта часто отправляет всё подряд как application/octet-stream или text/plain. */
export function previewFormat(filename: string | null | undefined, mimeType?: string | null): string | null {
  let mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  let ext = extension(filename);
  if (ext == "pdf" || mime == "application/pdf") {
    return "pdf";
  }
  if (ext == "ts" && mime.startsWith("video/")) {
    return null; // видеопоток MPEG, а не TypeScript
  }
  if (kindOfFormat(ext)) {
    return ext;
  }
  if (Object.hasOwn(kMIMEFormats, mime)) {
    return kMIMEFormats[mime];
  }
  return mime.endsWith("+xml") ? "xml"
    : mime.endsWith("+json") ? "json"
    : mime.startsWith("text/") ? "txt"
    : null;
}

export function previewKind(filename: string | null | undefined, mimeType?: string | null): PreviewKind | null {
  let format = previewFormat(filename, mimeType);
  return format ? kindOfFormat(format) : null;
}

/** Картинку этого формата Chromium сам не показывает */
export function needsSystemImage(filename: string | null | undefined, mimeType?: string | null): boolean {
  return kSystemImageExt.includes(previewFormat(filename, mimeType));
}

export function textLanguage(format: string): string {
  return Object.hasOwn(kTextLanguages, format) ? kTextLanguages[format] : "";
}
