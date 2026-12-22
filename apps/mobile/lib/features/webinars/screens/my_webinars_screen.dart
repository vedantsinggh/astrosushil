import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_typography.dart';
import '../providers/webinars_provider.dart';
import '../services/webinars_service.dart';
import 'webinar_detail_screen.dart';

class MyWebinarsScreen extends ConsumerStatefulWidget {
  const MyWebinarsScreen({super.key});

  @override
  ConsumerState<MyWebinarsScreen> createState() => _MyWebinarsScreenState();
}

class _MyWebinarsScreenState extends ConsumerState<MyWebinarsScreen> {
  String _status = '';

  @override
  Widget build(BuildContext context) {
    final asyncList = ref.watch(myWebinarsProvider(_status));

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: const Text('My Webinars'),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(
              children: [
                for (final pair in [
                  ('', 'All'),
                  ('upcoming', 'Upcoming'),
                  ('ongoing', 'Live'),
                  ('completed', 'Completed'),
                ]) ...[
                  ChoiceChip(
                    label: Text(pair.$2),
                    selected: _status == pair.$1,
                    onSelected: (_) => setState(() => _status = pair.$1),
                  ),
                  const SizedBox(width: 8),
                ],
              ],
            ),
          ),
          Expanded(
            child: asyncList.when(
              data: (items) {
                if (items.isEmpty) {
                  return const Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.video_library_outlined,
                              size: 48, color: Colors.grey),
                          SizedBox(height: 8),
                          Text(
                              'You have no accessible webinars in this category yet.'),
                        ],
                      ),
                    ),
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async =>
                      ref.invalidate(myWebinarsProvider(_status)),
                  child: ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 12),
                    itemBuilder: (context, idx) {
                      final w = items[idx];
                      final dateStr = DateFormat('d MMM yyyy · h:mm a')
                          .format(w.scheduledStartAt.toLocal());
                      return Card(
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14)),
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(w.title,
                                  style: AppTypography.titleMedium
                                      .copyWith(color: AppColors.primary)),
                              const SizedBox(height: 4),
                              Text(
                                  '$dateStr · ${w.durationMinutes} min · ${w.lifecycleStatus}',
                                  style: AppTypography.bodySmall),
                              if (w.recordings.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Text(
                                    '${w.recordings.length} recording(s) available',
                                    style: AppTypography.labelSmall
                                        .copyWith(color: AppColors.saffronDeep),
                                  ),
                                ),
                              const SizedBox(height: 10),
                              Row(
                                children: [
                                  OutlinedButton(
                                    onPressed: () {
                                      Navigator.of(context).push(
                                        MaterialPageRoute(
                                          builder: (_) => WebinarDetailScreen(
                                              idOrSlug: w.id),
                                        ),
                                      );
                                    },
                                    child: const Text('Details'),
                                  ),
                                  const SizedBox(width: 8),
                                  if (w.hasAccess && w.isJoinableLifecycle)
                                    ElevatedButton.icon(
                                      onPressed: () async {
                                        try {
                                          final join = await ref
                                              .read(webinarsServiceProvider)
                                              .requestJoinLink(w.id);
                                          final res = await WebinarsService
                                              .launchExternalMeetingUrl(
                                                  join.zoomMeetingUrl);
                                          if (!res.launched &&
                                              context.mounted) {
                                            ScaffoldMessenger.of(context)
                                                .showSnackBar(
                                              SnackBar(
                                                  content: Text(res
                                                          .errorMessage ??
                                                      'Unable to open Zoom link')),
                                            );
                                          }
                                        } catch (e) {
                                          if (context.mounted) {
                                            ScaffoldMessenger.of(context)
                                                .showSnackBar(
                                              SnackBar(
                                                  content: Text(e.toString())),
                                            );
                                          }
                                        }
                                      },
                                      icon:
                                          const Icon(Icons.videocam, size: 16),
                                      label: const Text('Join'),
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: Colors.green.shade700,
                                        foregroundColor: Colors.white,
                                      ),
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                );
              },
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (err, _) => Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(err.toString()),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: () =>
                          ref.invalidate(myWebinarsProvider(_status)),
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
