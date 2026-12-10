from django.urls import path

from . import views

urlpatterns = [
    path('<int:project_pk>/selections/', views.SelectionListCreateView.as_view()),
    path('<int:project_pk>/selections/<int:pk>/', views.SelectionDetailView.as_view()),
    path('<int:project_pk>/selections/<int:pk>/publish/', views.SelectionPublishView.as_view()),
    path('<int:project_pk>/selections/<int:pk>/choose/', views.SelectionChooseView.as_view()),
    path('<int:project_pk>/selections/<int:pk>/confirm/', views.SelectionConfirmView.as_view()),
    path('<int:project_pk>/selections/<int:pk>/reopen/', views.SelectionReopenView.as_view()),
    path('<int:project_pk>/selections/<int:pk>/cancel/', views.SelectionCancelView.as_view()),
    path('<int:project_pk>/selections/<int:selection_pk>/options/', views.SelectionOptionCreateView.as_view()),
    path('<int:project_pk>/selections/<int:selection_pk>/options/<int:pk>/', views.SelectionOptionDetailView.as_view()),
]
