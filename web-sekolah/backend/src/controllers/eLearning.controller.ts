// src/controllers/eLearning.controller.ts
import { Request, Response, NextFunction } from 'express';
import prisma from '../config/database';
import { ELearningService } from '../services/eLearning.service';
import { ResponseHelper } from '../utils/responseHelper';
import { AppError } from '../utils/AppError';

const pagination = (req: Request) => ({
  page: req.query.page ? Number(req.query.page) : undefined,
  limit: req.query.limit ? Number(req.query.limit) : undefined,
});

export class ELearningController {
  private service = new ELearningService();

  // MATERI
  getMateri = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.getMateri(pagination(req), req.query);
      return ResponseHelper.success(res, result);
    } catch (error) {
      next(error);
    }
  };

  getMateriById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const materi = await this.service.getMateriById(req.params.id);
      return ResponseHelper.success(res, { materi });
    } catch (error) {
      next(error);
    }
  };

  createMateri = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const materi = await this.service.createMateri(req.body);
      return ResponseHelper.created(res, { materi }, 'Materi berhasil dibuat');
    } catch (error) {
      next(error);
    }
  };

  updateMateri = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const materi = await this.service.updateMateri(req.params.id, req.body);
      return ResponseHelper.success(res, { materi }, 'Materi berhasil diperbarui');
    } catch (error) {
      next(error);
    }
  };

  deleteMateri = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.deleteMateri(req.params.id);
      return ResponseHelper.success(res, null, 'Materi berhasil dihapus');
    } catch (error) {
      next(error);
    }
  };

  // TUGAS
  getTugas = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.getTugas(pagination(req), req.query);
      return ResponseHelper.success(res, result);
    } catch (error) {
      next(error);
    }
  };

  getTugasById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tugas = await this.service.getTugasById(req.params.id);
      return ResponseHelper.success(res, { tugas });
    } catch (error) {
      next(error);
    }
  };

  createTugas = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tugas = await this.service.createTugas(req.body);
      return ResponseHelper.created(res, { tugas }, 'Tugas berhasil dibuat');
    } catch (error) {
      next(error);
    }
  };

  updateTugas = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tugas = await this.service.updateTugas(req.params.id, req.body);
      return ResponseHelper.success(res, { tugas }, 'Tugas berhasil diperbarui');
    } catch (error) {
      next(error);
    }
  };

  deleteTugas = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.deleteTugas(req.params.id);
      return ResponseHelper.success(res, null, 'Tugas berhasil dihapus');
    } catch (error) {
      next(error);
    }
  };

  // JAWABAN
  submitJawaban = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user?.id;
      const siswa = await prisma.siswa.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!siswa) {
        throw new AppError('Data siswa tidak ditemukan', 404);
      }
      const jawaban = await this.service.submitJawaban(
        req.params.tugasId,
        siswa.id,
        req.body
      );
      return ResponseHelper.created(res, { jawaban }, 'Jawaban berhasil dikirim');
    } catch (error) {
      next(error);
    }
  };

  nilaiJawaban = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const jawaban = await this.service.nilaiJawaban(req.params.jawabanId, {
        nilai: Number(req.body.nilai),
        komentar: req.body.komentar,
      });
      return ResponseHelper.success(res, { jawaban }, 'Jawaban berhasil dinilai');
    } catch (error) {
      next(error);
    }
  };

  getJawabanByTugas = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const jawaban = await this.service.getJawabanByTugas(req.params.tugasId);
      return ResponseHelper.success(res, { items: jawaban });
    } catch (error) {
      next(error);
    }
  };
}
