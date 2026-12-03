import 'package:flutter/material.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_typography.dart';
import '../models/webinar_models.dart';
import '../services/webinars_service.dart';

class WebinarRecordingScreen extends StatefulWidget {
  final String webinarTitle;
  final WebinarRecording recording;

  const WebinarRecordingScreen({
    super.key,
    required this.webinarTitle,
    required this.recording,
  });

  @override
  State<WebinarRecordingScreen> createState() => _WebinarRecordingScreenState();
}

class _WebinarRecordingScreenState extends State<WebinarRecordingScreen> {
  bool _opening = false;

  Future<void> _openRecording() async {
    final url = widget.recording.recordingUrl;
    if (url == null || url.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Recording URL is not available.')),
      );
      return;
    }
    setState(() => _opening = true);
    final res = await WebinarsService.launchExternalMeetingUrl(url);
    if (mounted) {
      setState(() => _opening = false);
      if (!res.launched) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
              content: Text(res.errorMessage ?? 'Unable to open recording.')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final rec = widget.recording;
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: Text(rec.title),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
      ),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              height: 180,
              width: double.infinity,
              decoration: BoxDecoration(
                color: AppColors.primary,
                borderRadius: BorderRadius.circular(16),
              ),
              child: const Center(
                child: Icon(Icons.play_circle_fill,
                    size: 64, color: AppColors.goldLight),
              ),
            ),
            const SizedBox(height: 16),
            Text(rec.title,
                style: AppTypography.headlineLarge
                    .copyWith(color: AppColors.primary)),
            const SizedBox(height: 6),
            Text('Webinar: ${widget.webinarTitle}',
                style: AppTypography.bodyMedium),
            const SizedBox(height: 6),
            Text('Format: ${rec.recordingType} · Access: ${rec.visibility}',
                style: AppTypography.bodySmall),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: _opening ? null : _openRecording,
                icon: const Icon(Icons.open_in_new),
                label: Text(_opening ? 'Opening…' : 'Play Recording'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
