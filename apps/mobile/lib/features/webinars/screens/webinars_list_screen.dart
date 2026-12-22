import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_typography.dart';
import '../models/webinar_models.dart';
import '../providers/webinars_provider.dart';
import 'my_webinars_screen.dart';
import 'webinar_detail_screen.dart';
import 'webinar_series_detail_screen.dart';

class WebinarsListScreen extends ConsumerStatefulWidget {
  const WebinarsListScreen({super.key});

  @override
  ConsumerState<WebinarsListScreen> createState() => _WebinarsListScreenState();
}

class _WebinarsListScreenState extends ConsumerState<WebinarsListScreen> {
  final TextEditingController _searchController = TextEditingController();
  Timer? _debounce;

  static const _statusTabs = [
    ('', 'All'),
    ('upcoming', 'Upcoming'),
    ('ongoing', 'Live'),
    ('completed', 'Completed'),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(webinarsListProvider.notifier).load();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  void _onSearchChanged(String val) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      ref.read(webinarsListProvider.notifier).load(search: val);
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(webinarsListProvider);
    final seriesAsync = ref.watch(webinarSeriesListProvider);

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: const Text('Live Webinars'),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        actions: [
          TextButton.icon(
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const MyWebinarsScreen()),
              );
            },
            icon: const Icon(Icons.video_library_outlined,
                color: AppColors.goldLight, size: 18),
            label: const Text('My Webinars',
                style: TextStyle(color: AppColors.goldLight)),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(webinarSeriesListProvider);
          await ref.read(webinarsListProvider.notifier).load();
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Search box
            TextField(
              controller: _searchController,
              onChanged: _onSearchChanged,
              decoration: InputDecoration(
                hintText: 'Search webinars or speakers…',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _searchController.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.clear),
                        onPressed: () {
                          _searchController.clear();
                          ref
                              .read(webinarsListProvider.notifier)
                              .load(search: '');
                        },
                      )
                    : null,
                filled: true,
                fillColor: AppColors.cardSurface,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: const BorderSide(color: AppColors.cardBorder),
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Status filter chips
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final tab in _statusTabs) ...[
                    ChoiceChip(
                      label: Text(tab.$2),
                      selected: state.statusFilter == tab.$1,
                      onSelected: (_) => ref
                          .read(webinarsListProvider.notifier)
                          .load(statusFilter: tab.$1),
                    ),
                    const SizedBox(width: 8),
                  ],
                  ChoiceChip(
                    label: const Text('Free'),
                    selected: state.accessFilter == 'FREE',
                    onSelected: (sel) => ref
                        .read(webinarsListProvider.notifier)
                        .load(accessFilter: sel ? 'FREE' : ''),
                  ),
                  const SizedBox(width: 8),
                  ChoiceChip(
                    label: const Text('Paid'),
                    selected: state.accessFilter == 'PAID',
                    onSelected: (sel) => ref
                        .read(webinarsListProvider.notifier)
                        .load(accessFilter: sel ? 'PAID' : ''),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Series section
            seriesAsync.when(
              data: (seriesList) {
                if (seriesList.isEmpty) return const SizedBox.shrink();
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Webinar Series',
                        style: AppTypography.titleMedium
                            .copyWith(color: AppColors.primary)),
                    const SizedBox(height: 8),
                    SizedBox(
                      height: 112,
                      child: ListView.separated(
                        scrollDirection: Axis.horizontal,
                        itemCount: seriesList.length,
                        separatorBuilder: (_, __) => const SizedBox(width: 12),
                        itemBuilder: (context, idx) {
                          final s = seriesList[idx];
                          return InkWell(
                            onTap: () {
                              Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) =>
                                      WebinarSeriesDetailScreen(idOrSlug: s.id),
                                ),
                              );
                            },
                            borderRadius: BorderRadius.circular(14),
                            child: Container(
                              width: 230,
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: AppColors.cardSurfaceWarm,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: AppColors.goldBorder),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    s.title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: AppTypography.titleSmall
                                        .copyWith(color: AppColors.primary),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    s.description,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: AppTypography.bodySmall,
                                  ),
                                  const Spacer(),
                                  Text(
                                    '${s.sessionCount} sessions →',
                                    style: AppTypography.labelSmall
                                        .copyWith(color: AppColors.saffronDeep),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    const SizedBox(height: 20),
                  ],
                );
              },
              loading: () => const SizedBox.shrink(),
              error: (_, __) => const SizedBox.shrink(),
            ),

            // Webinars list
            if (state.isLoading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (state.error != null)
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.red.shade50,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  children: [
                    Text(state.error!,
                        style: TextStyle(color: Colors.red.shade900)),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: () =>
                          ref.read(webinarsListProvider.notifier).load(),
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              )
            else if (state.items.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(
                  child: Column(
                    children: [
                      Icon(Icons.videocam_off_outlined,
                          size: 48, color: Colors.grey),
                      SizedBox(height: 8),
                      Text('No webinars found matching your filters.'),
                    ],
                  ),
                ),
              )
            else ...[
              for (final w in state.items) ...[
                _WebinarCard(
                  webinar: w,
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => WebinarDetailScreen(idOrSlug: w.id),
                      ),
                    );
                  },
                ),
                const SizedBox(height: 12),
              ],
              if (state.hasMore)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: OutlinedButton(
                    onPressed: state.isLoadingMore
                        ? null
                        : () =>
                            ref.read(webinarsListProvider.notifier).loadMore(),
                    child: state.isLoadingMore
                        ? const SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(strokeWidth: 2))
                        : const Text('Load More'),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _WebinarCard extends StatelessWidget {
  final WebinarModel webinar;
  final VoidCallback onTap;

  const _WebinarCard({required this.webinar, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final dateText = DateFormat('EEE, d MMM yyyy · h:mm a')
        .format(webinar.scheduledStartAt.toLocal());

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        decoration: BoxDecoration(
          color: AppColors.cardSurface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.cardBorder),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (webinar.bannerImageUrl != null &&
                webinar.bannerImageUrl!.isNotEmpty)
              Image.network(
                webinar.bannerImageUrl!,
                height: 160,
                width: double.infinity,
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => _PlaceholderBanner(),
              )
            else
              _PlaceholderBanner(),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      _Pill(
                          label: webinar.lifecycleStatus,
                          color: AppColors.primary),
                      const SizedBox(width: 8),
                      _Pill(
                        label: webinar.formattedPrice,
                        color: webinar.isFree
                            ? Colors.green.shade700
                            : AppColors.saffronDeep,
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    webinar.title,
                    style: AppTypography.titleMedium
                        .copyWith(color: AppColors.primary),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    webinar.shortDescription,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.bodySmall,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      const Icon(Icons.person_outline,
                          size: 15, color: AppColors.secondary),
                      const SizedBox(width: 4),
                      Expanded(
                          child: Text(webinar.speakerName,
                              style: AppTypography.bodySmall)),
                      const Icon(Icons.schedule,
                          size: 15, color: AppColors.secondary),
                      const SizedBox(width: 4),
                      Text('${webinar.durationMinutes} min',
                          style: AppTypography.bodySmall),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '$dateText (${webinar.timezone})',
                    style: AppTypography.labelSmall
                        .copyWith(color: AppColors.secondary),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PlaceholderBanner extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Container(
      height: 120,
      width: double.infinity,
      color: AppColors.canvasSecondary,
      child: const Center(
        child: Icon(Icons.live_tv_rounded, size: 42, color: AppColors.primary),
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  final String label;
  final Color color;

  const _Pill({required this.label, required this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        label,
        style:
            TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color),
      ),
    );
  }
}
