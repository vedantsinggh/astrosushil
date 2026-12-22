import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/providers/auth_provider.dart';
import '../models/webinar_models.dart';
import '../services/webinars_service.dart';

final webinarsServiceProvider = Provider<WebinarsService>((ref) {
  final apiClient = ref.read(apiClientProvider);
  return WebinarsService(apiClient: apiClient);
});

class WebinarsListState {
  final List<WebinarModel> items;
  final bool isLoading;
  final bool isLoadingMore;
  final String? error;
  final int page;
  final int totalPages;
  final String statusFilter;
  final String accessFilter;
  final String search;

  const WebinarsListState({
    this.items = const [],
    this.isLoading = false,
    this.isLoadingMore = false,
    this.error,
    this.page = 1,
    this.totalPages = 1,
    this.statusFilter = '',
    this.accessFilter = '',
    this.search = '',
  });

  bool get hasMore => page < totalPages;

  WebinarsListState copyWith({
    List<WebinarModel>? items,
    bool? isLoading,
    bool? isLoadingMore,
    String? error,
    bool clearError = false,
    int? page,
    int? totalPages,
    String? statusFilter,
    String? accessFilter,
    String? search,
  }) {
    return WebinarsListState(
      items: items ?? this.items,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      error: clearError ? null : (error ?? this.error),
      page: page ?? this.page,
      totalPages: totalPages ?? this.totalPages,
      statusFilter: statusFilter ?? this.statusFilter,
      accessFilter: accessFilter ?? this.accessFilter,
      search: search ?? this.search,
    );
  }
}

class WebinarsListNotifier extends StateNotifier<WebinarsListState> {
  final WebinarsService _service;

  WebinarsListNotifier(this._service) : super(const WebinarsListState());

  Future<void> load({
    String? statusFilter,
    String? accessFilter,
    String? search,
  }) async {
    final nextStatus = statusFilter ?? state.statusFilter;
    final nextAccess = accessFilter ?? state.accessFilter;
    final nextSearch = search ?? state.search;

    state = state.copyWith(
      isLoading: true,
      clearError: true,
      statusFilter: nextStatus,
      accessFilter: nextAccess,
      search: nextSearch,
      page: 1,
    );

    try {
      final result = await _service.fetchWebinars(
        page: 1,
        limit: 12,
        status: nextStatus.isEmpty ? null : nextStatus,
        accessType: nextAccess.isEmpty ? null : nextAccess,
        search: nextSearch.isEmpty ? null : nextSearch,
      );
      state = state.copyWith(
        items: result.items,
        isLoading: false,
        page: result.page,
        totalPages: result.totalPages,
      );
    } catch (e) {
      state = state.copyWith(isLoading: false, error: e.toString());
    }
  }

  Future<void> loadMore() async {
    if (state.isLoadingMore || !state.hasMore) return;
    state = state.copyWith(isLoadingMore: true);
    try {
      final nextPage = state.page + 1;
      final result = await _service.fetchWebinars(
        page: nextPage,
        limit: 12,
        status: state.statusFilter.isEmpty ? null : state.statusFilter,
        accessType: state.accessFilter.isEmpty ? null : state.accessFilter,
        search: state.search.isEmpty ? null : state.search,
      );
      state = state.copyWith(
        items: [...state.items, ...result.items],
        isLoadingMore: false,
        page: result.page,
        totalPages: result.totalPages,
      );
    } catch (e) {
      state = state.copyWith(isLoadingMore: false, error: e.toString());
    }
  }
}

final webinarsListProvider =
    StateNotifierProvider<WebinarsListNotifier, WebinarsListState>((ref) {
  return WebinarsListNotifier(ref.read(webinarsServiceProvider));
});

final webinarSeriesListProvider =
    FutureProvider.autoDispose<List<WebinarSeriesModel>>((ref) async {
  return ref.read(webinarsServiceProvider).fetchSeriesList();
});

final myWebinarsProvider = FutureProvider.autoDispose
    .family<List<WebinarModel>, String>((ref, status) async {
  final result = await ref.read(webinarsServiceProvider).fetchMyWebinars(
        status: status.isEmpty ? null : status,
      );
  return result.items;
});
