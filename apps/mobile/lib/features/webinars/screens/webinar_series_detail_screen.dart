import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_typography.dart';
import '../models/webinar_models.dart';
import '../providers/webinars_provider.dart';
import 'webinar_detail_screen.dart';

class WebinarSeriesDetailScreen extends ConsumerStatefulWidget {
  final String idOrSlug;

  const WebinarSeriesDetailScreen({super.key, required this.idOrSlug});

  @override
  ConsumerState<WebinarSeriesDetailScreen> createState() =>
      _WebinarSeriesDetailScreenState();
}

class _WebinarSeriesDetailScreenState
    extends ConsumerState<WebinarSeriesDetailScreen> {
  WebinarSeriesModel? _series;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await ref
          .read(webinarsServiceProvider)
          .fetchSeriesDetail(widget.idOrSlug);
      if (mounted) {
        setState(() {
          _series = data;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final series = _series;

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: Text(series?.title ?? 'Webinar Series'),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null || series == null
              ? Center(child: Text(_error ?? 'Series not found'))
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (series.bannerImageUrl != null &&
                        series.bannerImageUrl!.isNotEmpty)
                      ClipRRect(
                        borderRadius: BorderRadius.circular(14),
                        child: Image.network(
                          series.bannerImageUrl!,
                          height: 170,
                          width: double.infinity,
                          fit: BoxFit.cover,
                        ),
                      ),
                    const SizedBox(height: 12),
                    Text(series.title,
                        style: AppTypography.headlineLarge
                            .copyWith(color: AppColors.primary)),
                    const SizedBox(height: 6),
                    Text(series.description, style: AppTypography.bodyMedium),
                    const SizedBox(height: 16),
                    Text('Sessions (${series.sessions.length})',
                        style: AppTypography.titleMedium
                            .copyWith(color: AppColors.primary)),
                    const SizedBox(height: 8),
                    for (final sess in series.sessions)
                      Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          leading: CircleAvatar(
                            backgroundColor:
                                AppColors.primary.withValues(alpha: 0.1),
                            child: Text('${sess.sessionOrder}',
                                style:
                                    const TextStyle(color: AppColors.primary)),
                          ),
                          title: Text(sess.webinar.title),
                          subtitle: Text(
                            '${DateFormat('d MMM yyyy').format(sess.webinar.scheduledStartAt.toLocal())} · ${sess.webinar.formattedPrice} · ${sess.webinar.lifecycleStatus}',
                          ),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => WebinarDetailScreen(
                                    idOrSlug: sess.webinar.id),
                              ),
                            );
                          },
                        ),
                      ),
                  ],
                ),
    );
  }
}
