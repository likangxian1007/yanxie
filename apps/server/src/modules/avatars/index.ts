import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import multipart from '@fastify/multipart';
import { eq } from 'drizzle-orm';
import {
  ApiError,
  AVATAR_UPLOAD_FILE_RE,
  AVATAR_UPLOAD_MAX_BYTES,
  AVATAR_UPLOAD_PREFIX,
  type User,
} from '@srh/shared';
import { users } from '../../db/schema';
import { requireUser } from '../auth/guard';
import { toUser } from '../auth/service';
import type { ModuleDef } from '../types';
import {
  AVATAR_MIME,
  avatarDir,
  removeUploadedAvatar,
  sniffImage,
  type AvatarExt,
} from './service';

/**
 * 用户头像：上传自定义图片与读取（API.md §2.1）。预置头像是 Web 静态资源，不经过这里。
 *
 *   POST   /auth/me/avatar      multipart：file（png / jpeg / webp / gif，≤2 MB）→ 设为当前头像，返回 User
 *   GET    /avatars/:file       读取上传的头像（文件名随机，可长期缓存，不需要登录）
 *
 * 文件在 <STORAGE_DIR>/_avatars/ 下；换头像或恢复默认时删掉旧文件。
 */
export const avatarsModule: ModuleDef = {
  name: 'avatars',
  owner: 'backend',
  async register(app) {
    const ctx = app.ctx;

    // multipart 只在这个封装上下文里生效
    await app.register(async (api) => {
      await api.register(multipart, {
        limits: { fileSize: AVATAR_UPLOAD_MAX_BYTES, files: 1, fields: 2, fieldSize: 256 },
      });

      api.post('/auth/me/avatar', async (req): Promise<User> => {
        const user = await requireUser(req);
        if (!req.isMultipart()) {
          throw new ApiError('bad_request', '请用 multipart/form-data 上传文件');
        }
        let data: Buffer | null = null;
        try {
          for await (const part of req.parts()) {
            if (part.type !== 'file') continue;
            const buf = await part.toBuffer();
            if (part.fieldname === 'file' && !data) data = buf;
          }
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code === 'FST_REQ_FILE_TOO_LARGE') {
            throw new ApiError('bad_request', '头像图片不能超过 2 MB');
          }
          if (code?.startsWith('FST_')) throw new ApiError('bad_request', '上传内容无法解析');
          throw err;
        }
        if (!data) throw new ApiError('bad_request', '缺少 file 字段');
        const ext = sniffImage(data);
        if (!ext) throw new ApiError('bad_request', '头像只支持 PNG、JPG、WebP 或 GIF 图片');

        const file = `${randomBytes(12).toString('hex')}.${ext}`;
        await mkdir(avatarDir(ctx), { recursive: true });
        await writeFile(join(avatarDir(ctx), file), data);

        const [row] = await ctx.db.db
          .update(users)
          .set({ avatarUrl: `${AVATAR_UPLOAD_PREFIX}${file}` })
          .where(eq(users.id, user.id))
          .returning();
        await removeUploadedAvatar(ctx, user.avatarUrl);
        return toUser(row!);
      });
    });

    app.get<{ Params: { file: string } }>('/avatars/:file', async (req, reply) => {
      const { file } = req.params;
      if (!AVATAR_UPLOAD_FILE_RE.test(file)) throw new ApiError('not_found', '头像不存在');
      const path = join(avatarDir(ctx), file);
      const info = await stat(path).catch(() => null);
      if (!info?.isFile()) throw new ApiError('not_found', '头像不存在');
      const ext = file.slice(file.lastIndexOf('.') + 1) as AvatarExt;
      return reply
        .header('Content-Type', AVATAR_MIME[ext])
        .header('Content-Length', String(info.size))
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .send(createReadStream(path));
    });
  },
};
