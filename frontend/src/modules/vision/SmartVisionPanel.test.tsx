import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SmartVisionPanel } from './SmartVisionPanel';

describe('SmartVisionPanel (Phase 4)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('uploads an image for YOLO object detection and speaks the result', async () => {
    const onSpeakResult = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/vision/capabilities')) {
        return {
          ok: true,
          json: async () => ({
            yolo_available: true,
            yolo_model_path: 'yolov8n.pt',
            cloud_vision_configured: false,
            depth_estimation_supported: false,
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          detections: [
            {
              label: 'chair',
              confidence: 0.92,
              direction: 'front',
              area_ratio: 0.2,
              bbox: { x_min: 0.3, y_min: 0.3, x_max: 0.7, y_max: 0.9 },
              is_obstacle_candidate: true,
              proximity: 'nearby',
            },
          ],
          spoken_summary: 'There is a chair in front of you.',
          model_name: 'yolov8n.pt',
          distance_estimation_supported: false,
        }),
      } as Response;
    });

    const { container } = render(
      <SmartVisionPanel
        mode="object_detection"
        onSpeakResult={onSpeakResult}
        externalCaptureTrigger={0}
      />,
    );

    const fileInput = container.querySelector('#vision-upload-input') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'room.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('There is a chair in front of you.')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalled();
    expect(onSpeakResult).toHaveBeenCalledWith('There is a chair in front of you.');
  });

  it('uploads an image for OCR and renders extracted text', async () => {
    const onSpeakResult = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/vision/capabilities')) {
        return {
          ok: true,
          json: async () => ({
            yolo_available: true,
            yolo_model_path: 'yolov8n.pt',
            cloud_vision_configured: true,
            depth_estimation_supported: false,
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          extracted_text: 'PHARMACY OPEN 24 HOURS',
          spoken_text: 'Text detected: PHARMACY OPEN 24 HOURS',
          has_text: true,
          engine: 'google_cloud_vision',
          confidence_note: null,
        }),
      } as Response;
    });

    const { container } = render(
      <SmartVisionPanel
        mode="read_text"
        onSpeakResult={onSpeakResult}
        externalCaptureTrigger={0}
      />,
    );

    const fileInput = container.querySelector('#vision-upload-input') as HTMLInputElement;
    const file = new File([new Uint8Array([4, 5, 6])], 'sign.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('PHARMACY OPEN 24 HOURS')).toBeInTheDocument();
    });
    expect(onSpeakResult).toHaveBeenCalledWith('Text detected: PHARMACY OPEN 24 HOURS');
  });
});
